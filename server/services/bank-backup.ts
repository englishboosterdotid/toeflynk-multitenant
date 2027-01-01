import { and, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { partFamilies, questionBank, questionGroups } from '../db/schema'
import { cell, parseTable, type CsvRow, type CsvTable } from '../lib/csv'
import { newId } from '../lib/ids'
import type { Option, QuestionExtra, QuestionType } from '../../shared/types'

/**
 * Full question-bank backup. Unlike the lightweight importer this format keeps
 * stable IDs for questions and groups, because historical attempts reference
 * those IDs. Restore is an upsert — rows missing from the file are never
 * deleted, so an old backup cannot silently wipe newer questions.
 */

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const
export const BACKUP_HEADERS = [
  'id',
  'family',
  'group_id',
  'group',
  'group_title',
  'group_body',
  'group_audio_url',
  'group_image_url',
  'type',
  'stem',
  ...OPTION_KEYS.map((key) => `option_${key.toLowerCase()}`),
  ...OPTION_KEYS.map((key) => `match_${key.toLowerCase()}`),
  'correct',
  'audio_url',
  'image_url',
  'difficulty',
  'explanation',
  'tags',
  'status',
  'superseded_by',
]

const esc = (value: unknown) => {
  const text = value == null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function serializeCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((row) => row.map(esc).join(',')).join('\r\n') + '\r\n'
}

export async function exportBankCsv(filters: { familyId?: string; status?: string } = {}) {
  const familyRows = await db.select().from(partFamilies)
  const familyById = new Map(familyRows.map((family) => [family.id, family]))

  const conditions = []
  if (filters.familyId) conditions.push(eq(questionBank.familyId, filters.familyId))
  if (filters.status) conditions.push(eq(questionBank.status, filters.status))
  const questions = await db
    .select()
    .from(questionBank)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(questionBank.familyId, questionBank.createdAt)

  const groupIds = [...new Set(questions.map((q) => q.groupId).filter(Boolean))] as string[]
  const groups = groupIds.length
    ? await db.select().from(questionGroups).where(inArray(questionGroups.id, groupIds))
    : []
  const groupById = new Map(groups.map((group) => [group.id, group]))

  const rows = questions.map((question) => {
    const family = familyById.get(question.familyId)
    const group = question.groupId ? groupById.get(question.groupId) : undefined
    const options = question.optionsJson ?? []
    const right = question.extraJson?.right ?? []
    const correctCell =
      question.type === 'cloze' ? (question.correctJson ?? []).join('|') : (question.correctJson ?? []).join(',')
    return [
      question.id,
      family?.code ?? '',
      question.groupId ?? '',
      group ? `group:${group.id}` : '',
      group?.title ?? '',
      group?.body ?? '',
      group?.audioUrl ?? '',
      group?.imageUrl ?? '',
      question.type,
      question.stem,
      ...OPTION_KEYS.map((key) => options.find((option) => option.key === key)?.text ?? ''),
      ...OPTION_KEYS.map((key) => right.find((option) => option.key === key)?.text ?? ''),
      correctCell,
      question.audioUrl ?? '',
      question.imageUrl ?? '',
      question.difficulty,
      question.explanation ?? '',
      (question.tags ?? []).join(';'),
      question.status,
      question.supersededBy ?? '',
    ]
  })

  return { csv: '\uFEFF' + serializeCsv(BACKUP_HEADERS, rows), count: rows.length }
}

interface RestoreIssue {
  line: number
  message: string
}

export interface RestoreResult {
  ok: boolean
  dryRun: boolean
  questions: number
  groups: number
  skipped: number
  issues: RestoreIssue[]
}

function optionList(table: CsvTable, row: CsvRow): Option[] {
  return OPTION_KEYS.map((key) => ({
    key,
    text: cell(table, row, `option_${key.toLowerCase()}`),
  })).filter((option) => option.text !== '')
}

function matchOptionList(table: CsvTable, row: CsvRow): Option[] {
  return OPTION_KEYS.map((key) => ({
    key,
    text: cell(table, row, `match_${key.toLowerCase()}`),
  })).filter((option) => option.text !== '')
}

function tags(raw: string) {
  return raw.split(/[;,|]/).map((tag) => tag.trim()).filter(Boolean).slice(0, 12)
}

export async function restoreBankCsv(csv: string, dryRun = false): Promise<RestoreResult> {
  const table = parseTable(csv)
  const issues: RestoreIssue[] = []
  if (!table.rows.length) {
    return { ok: false, dryRun, questions: 0, groups: 0, skipped: 0, issues: [{ line: 1, message: 'CSV kosong' }] }
  }

  const codes = [...new Set(table.rows.map((row) => cell(table, row, 'family')).filter(Boolean))]
  const families = codes.length ? await db.select().from(partFamilies).where(inArray(partFamilies.code, codes)) : []
  const familyByCode = new Map(families.map((family) => [family.code, family]))

  const groupRefs = [...new Set(table.rows.map((row) => cell(table, row, 'group_id')).filter(Boolean))]
  const oldGroups = groupRefs.length ? await db.select().from(questionGroups).where(inArray(questionGroups.id, groupRefs)) : []
  const groupById = new Map(oldGroups.map((group) => [group.id, group]))

  interface PlannedGroup {
    id: string
    familyId: string
    title: string | null
    body: string | null
    audioUrl: string | null
    imageUrl: string | null
    position: number
  }
  interface PlannedQuestion {
    id: string
    familyId: string
    groupId: string | null
    type: QuestionType
    stem: string
    options: Option[]
    correct: string[]
    extraJson: QuestionExtra | null
    audioUrl: string | null
    imageUrl: string | null
    difficulty: string
    explanation: string | null
    tags: string[]
    status: string
    supersededBy: string | null
  }

  const groups = new Map<string, PlannedGroup>()
  const questions: PlannedQuestion[] = []
  let skipped = 0

  for (const row of table.rows) {
    const family = familyByCode.get(cell(table, row, 'family'))
    if (!family) {
      issues.push({ line: row.line, message: `Family "${cell(table, row, 'family')}" tidak dikenal` })
      skipped++
      continue
    }
    const stem = cell(table, row, 'stem')
    if (stem.length < 3) {
      issues.push({ line: row.line, message: 'Stem terlalu pendek' })
      skipped++
      continue
    }
    const id = cell(table, row, 'id') || newId('qst')
    const rawGroupId = cell(table, row, 'group_id')
    const rawGroupKey = cell(table, row, 'group')
    let groupId: string | null = null

    if (rawGroupId || rawGroupKey) {
      groupId = rawGroupId || `grp_restore_${family.code}_${rawGroupKey}`
      if (!groups.has(groupId)) {
        const existing = groupById.get(groupId)
        groups.set(groupId, {
          id: groupId,
          familyId: family.id,
          title: cell(table, row, 'group_title') || existing?.title || null,
          body: cell(table, row, 'group_body') || existing?.body || null,
          audioUrl: cell(table, row, 'group_audio_url') || existing?.audioUrl || null,
          imageUrl: cell(table, row, 'group_image_url') || existing?.imageUrl || null,
          position: Number(cell(table, row, 'group_position')) || existing?.position || 0,
        })
      }
    }

    const type = cell(table, row, 'type') || 'mc'
    if (!['mc', 'multi', 'essay', 'speaking', 'matching', 'cloze', 'ordering'].includes(type)) {
      issues.push({ line: row.line, message: `Tipe soal "${type}" tidak dikenal` })
      skipped++
      continue
    }

    const rawCorrect = cell(table, row, 'correct')
    const correct =
      type === 'cloze'
        ? rawCorrect.split(/[|;]/).map((token) => token.trim()).filter(Boolean)
        : rawCorrect.split(/[,;|]/).map((key) => key.trim().toUpperCase()).filter(Boolean)
    const rightOptions = type === 'matching' ? matchOptionList(table, row) : []

    questions.push({
      id,
      familyId: family.id,
      groupId,
      type: type as QuestionType,
      stem,
      options: optionList(table, row),
      correct,
      extraJson: type === 'matching' ? { right: rightOptions } : null,
      audioUrl: cell(table, row, 'audio_url') || null,
      imageUrl: cell(table, row, 'image_url') || null,
      difficulty: cell(table, row, 'difficulty') || 'medium',
      explanation: cell(table, row, 'explanation') || null,
      tags: tags(cell(table, row, 'tags')),
      status: cell(table, row, 'status') || 'active',
      supersededBy: cell(table, row, 'superseded_by') || null,
    })
  }

  const result: RestoreResult = {
    ok: issues.length === 0,
    dryRun,
    questions: questions.length,
    groups: groups.size,
    skipped,
    issues,
  }
  if (!result.ok || dryRun) return result

  await db.transaction(async (tx) => {
    const groupValues = [...groups.values()]
    for (let i = 0; i < groupValues.length; i += 200) {
      await tx
        .insert(questionGroups)
        .values(groupValues.slice(i, i + 200))
        .onConflictDoUpdate({
          target: questionGroups.id,
          set: {
            familyId: sql`excluded.family_id`,
            title: sql`excluded.title`,
            body: sql`excluded.body`,
            audioUrl: sql`excluded.audio_url`,
            imageUrl: sql`excluded.image_url`,
            position: sql`excluded.position`,
          },
        })
    }

    for (let i = 0; i < questions.length; i += 200) {
      await tx
        .insert(questionBank)
        .values(questions.slice(i, i + 200))
        .onConflictDoUpdate({
          target: questionBank.id,
          set: {
            familyId: sql`excluded.family_id`,
            groupId: sql`excluded.group_id`,
            type: sql`excluded.type`,
            stem: sql`excluded.stem`,
            optionsJson: sql`excluded.options_json`,
            correctJson: sql`excluded.correct_json`,
            extraJson: sql`excluded.extra_json`,
            audioUrl: sql`excluded.audio_url`,
            imageUrl: sql`excluded.image_url`,
            difficulty: sql`excluded.difficulty`,
            explanation: sql`excluded.explanation`,
            tags: sql`excluded.tags`,
            status: sql`excluded.status`,
            supersededBy: sql`excluded.superseded_by`,
          },
        })
    }
  })

  return result
}

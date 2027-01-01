import { inArray } from 'drizzle-orm'
import { db } from '../db/client'
import { partFamilies, questionBank, questionGroups } from '../db/schema'
import { newId } from '../lib/ids'
import { cell, parseTable, type CsvTable, type CsvRow } from '../lib/csv'
import { formatMatchingPair, normalizeStem, parseClozeStem } from '../../shared/questions'
import type { Option, QuestionExtra, QuestionType } from '../../shared/types'

/**
 * CSV → question bank importer.
 *
 * One row = one question. A question may optionally belong to a group (a shared
 * passage / audio prompt), which is created on first sight of the `group` key
 * within a family. The same file may span several families by setting the
 * `family` column per row.
 *
 * Recognised headers (case-insensitive, spaces → underscore):
 *   family*         family code, e.g. itp-listening-short
 *   stem*           question text
 *   option_a..h     option texts (A–H)
 *   options         alternative single column, "A: text | B: text"
 *   correct*        "A" or "A,C" or "1" (1-based index)
 *   type            mc (default) | multi | matching | cloze | ordering | essay | speaking
 *                   - matching : option_a..h = kolom kiri, match_a..h = kolom kanan, correct = "A:C,B:A"
 *                   - cloze    : stem memuat rumpang [[1]], [[2]]; option_a..h = bank kata (opsional);
 *                                correct = kunci bank per rumpang, atau teks jawaban dipisah "|"
 *                   - ordering : option_a..h = butir; correct = urutan kunci, mis. "C,A,B"
 *   match_a..h      kolom kanan untuk soal matching
 *   group           group key — rows sharing it share one stimulus
 *   group_title     heading shown above the stimulus
 *   group_body      passage text
 *   group_audio_url audio for the whole group
 *   group_image_url image for the whole group
 *   audio_url       per-question audio
 *   image_url       per-question image
 *   difficulty      easy | medium | hard (default medium)
 *   explanation     shown in answer review
 *   tags            semicolon separated
 */

const OPTION_KEYS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']

export interface ImportIssue {
  line: number
  family?: string
  message: string
}

export interface ImportResult {
  ok: boolean
  dryRun: boolean
  families: number
  groupsCreated: number
  questionsCreated: number
  skipped: number
  /** Baris valid yang dilewati karena stem-nya duplikat (sudah ada di bank atau di file yang sama). */
  duplicates: number
  issues: ImportIssue[]
  warnings: ImportIssue[]
}

function optionList(table: CsvTable, row: CsvRow): Option[] {
  const explicit = OPTION_KEYS.map((key) => ({
    key: key.toUpperCase(),
    text: cell(table, row, `option_${key}`),
  })).filter((opt) => opt.text !== '')

  if (explicit.length > 0) return explicit

  // Fallback: a single `options` column, "A: text | B: text" (or "|" separated).
  const packed = cell(table, row, 'options')
  if (!packed) return []
  return packed
    .split('|')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk, index) => {
      const match = chunk.match(/^([A-Ha-h])\s*[:.)-]\s*(.+)$/)
      return match
        ? { key: match[1].toUpperCase(), text: match[2].trim() }
        : { key: OPTION_KEYS[index]?.toUpperCase() ?? String(index + 1), text: chunk }
    })
}

function matchOptionList(table: CsvTable, row: CsvRow): Option[] {
  return OPTION_KEYS.map((key) => ({
    key: key.toUpperCase(),
    text: cell(table, row, `match_${key}`),
  })).filter((opt) => opt.text !== '')
}

function matchingPairs(raw: string, left: Option[], right: Option[]): string[] {
  if (!raw) return []
  return raw
    .split(/[,;|]/)
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => {
      const parts = token.split(/[:=]/).map((part) => part.trim().toUpperCase())
      if (parts.length !== 2) return token.toUpperCase()
      return formatMatchingPair(parts[0], parts[1])
    })
    .filter((pair) => {
      const [leftKey, rightKey] = pair.split(':')
      return left.some((opt) => opt.key === leftKey) && right.some((opt) => opt.key === rightKey)
    })
}

function clozeCorrectList(raw: string, options: Option[]): string[] {
  if (!raw) return []
  return raw
    .split(/[|;]/)
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => {
      if (!options.length) return token
      if (/^\d+$/.test(token)) return options[Number(token) - 1]?.key ?? token
      const upper = token.toUpperCase()
      const byKey = options.find((opt) => opt.key.toUpperCase() === upper)
      if (byKey) return byKey.key
      const byText = options.find((opt) => opt.text.trim().toLowerCase() === token.toLowerCase())
      return byText ? byText.key : token
    })
}

function correctList(raw: string, options: Option[]): string[] {
  if (!raw) return []
  return raw
    .split(/[,;|]/)
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => {
      // Numeric token → 1-based position, mapped onto the actual option keys.
      if (/^\d+$/.test(token)) {
        const index = Number(token) - 1
        return options[index]?.key ?? token.toUpperCase()
      }
      return token.toUpperCase()
    })
}

function orderingCorrectList(raw: string, options: Option[]): string[] {
  return correctList(raw, options)
}

function tagList(raw: string): string[] {
  if (!raw) return []
  return raw
    .split(/[;,|]/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 12)
}

export async function importQuestionCsv(
  csv: string,
  options: { dryRun?: boolean; defaultFamilyId?: string } = {},
): Promise<ImportResult> {
  const table = parseTable(csv)
  const dryRun = options.dryRun ?? false
  const issues: ImportIssue[] = []

  if (table.rows.length === 0) {
    return {
      ok: false,
      dryRun,
      families: 0,
      groupsCreated: 0,
      questionsCreated: 0,
      skipped: 0,
      duplicates: 0,
      issues: [{ line: 1, message: 'CSV kosong atau tidak memiliki baris data' }],
      warnings: [],
    }
  }

  // Resolve every family code up front so we fail fast with a useful message.
  const codes = new Set<string>()
  for (const row of table.rows) {
    const code = cell(table, row, 'family') || options.defaultFamilyId || ''
    if (code) codes.add(code)
  }
  const known = codes.size
    ? await db.select().from(partFamilies).where(inArray(partFamilies.code, [...codes]))
    : []
  const familyByCode = new Map(known.map((family) => [family.code, family]))

  interface PlannedQuestion {
    familyId: string
    familyCode: string
    line: number
    groupKey: string
    stem: string
    options: Option[]
    correct: string[]
    extra: QuestionExtra | null
    type: string
    audioUrl: string | null
    imageUrl: string | null
    difficulty: string
    explanation: string | null
    tags: string[]
  }
  interface PlannedGroup {
    familyId: string
    key: string
    title: string | null
    body: string | null
    audioUrl: string | null
    imageUrl: string | null
  }

  const planned: PlannedQuestion[] = []
  const groups = new Map<string, PlannedGroup>()

  for (const row of table.rows) {
    const code = cell(table, row, 'family') || options.defaultFamilyId || ''
    if (!code) {
      issues.push({ line: row.line, message: 'Kolom "family" kosong' })
      continue
    }
    const family = familyByCode.get(code)
    if (!family) {
      issues.push({ line: row.line, family: code, message: `Kode family "${code}" tidak dikenal` })
      continue
    }

    const stem = cell(table, row, 'stem')
    if (stem.length < 3) {
      issues.push({ line: row.line, family: code, message: 'Kolom "stem" kosong atau terlalu pendek' })
      continue
    }

    const type = (cell(table, row, 'type') || 'mc').toLowerCase()
    const knownTypes = ['mc', 'multi', 'matching', 'cloze', 'ordering', 'essay', 'speaking']
    if (!knownTypes.includes(type)) {
      issues.push({ line: row.line, family: code, message: `Tipe soal "${type}" tidak dikenal` })
      continue
    }
    const opts = optionList(table, row)
    const rightOpts = type === 'matching' ? matchOptionList(table, row) : []
    const rawCorrect = cell(table, row, 'correct')
    const correct =
      type === 'cloze'
        ? clozeCorrectList(rawCorrect, opts)
        : type === 'matching'
          ? matchingPairs(rawCorrect, opts, rightOpts)
          : type === 'ordering'
            ? orderingCorrectList(rawCorrect, opts)
            : type === 'essay' || type === 'speaking'
              ? []
              : correctList(rawCorrect, opts)

    if (type === 'mc' && opts.length < 2) {
      issues.push({ line: row.line, family: code, message: 'Soal pilihan ganda butuh minimal 2 opsi (option_a, option_b, …)' })
      continue
    }
    if (type === 'mc' && correct.length !== 1) {
      issues.push({ line: row.line, family: code, message: 'Soal pilihan ganda butuh tepat 1 jawaban benar di kolom "correct"' })
      continue
    }
    if (type === 'multi' && (opts.length < 2 || correct.length < 1)) {
      issues.push({ line: row.line, family: code, message: 'Soal multi jawaban butuh minimal 2 opsi dan 1 kunci benar' })
      continue
    }
    if (type === 'matching') {
      if (opts.length < 2 || rightOpts.length < 2) {
        issues.push({ line: row.line, family: code, message: 'Soal menjodohkan butuh minimal 2 kolom kiri (option_a…) dan 2 kolom kanan (match_a…)' })
        continue
      }
      if (correct.length !== opts.length) {
        issues.push({ line: row.line, family: code, message: `Jumlah pasangan (${correct.length}) harus sama dengan jumlah kolom kiri (${opts.length})` })
        continue
      }
    }
    if (type === 'cloze') {
      const blanks = parseClozeStem(stem).blanks
      if (blanks < 1) {
        issues.push({ line: row.line, family: code, message: 'Soal cloze butuh rumpang [[1]], [[2]], … di kolom "stem"' })
        continue
      }
      if (correct.length !== blanks) {
        issues.push({ line: row.line, family: code, message: `Jumlah jawaban (${correct.length}) harus sama dengan jumlah rumpang (${blanks})` })
        continue
      }
    }
    if (type === 'ordering') {
      if (opts.length < 2) {
        issues.push({ line: row.line, family: code, message: 'Soal urutan butuh minimal 2 butir (option_a, option_b, …)' })
        continue
      }
      const unique = new Set(correct)
      if (correct.length !== opts.length || unique.size !== opts.length || correct.some((key) => !opts.some((opt) => opt.key === key))) {
        issues.push({ line: row.line, family: code, message: 'Kolom "correct" harus memuat semua kunci opsi tepat satu kali (urutan benar)' })
        continue
      }
    }
    if (type !== 'matching' && type !== 'cloze' && type !== 'ordering' && type !== 'essay' && type !== 'speaking' && correct.some((key) => !opts.some((opt) => opt.key === key))) {
      issues.push({ line: row.line, family: code, message: `Kunci jawaban (${correct.join(',')}) tidak ada di daftar opsi` })
      continue
    }

    const difficulty = (cell(table, row, 'difficulty') || 'medium').toLowerCase()
    if (!['easy', 'medium', 'hard'].includes(difficulty)) {
      issues.push({ line: row.line, family: code, message: `Difficulty "${difficulty}" tidak valid (easy|medium|hard)` })
      continue
    }

    const groupKey = cell(table, row, 'group')
    if (groupKey) {
      const id = `${family.id}::${groupKey}`
      if (!groups.has(id)) {
        groups.set(id, {
          familyId: family.id,
          key: groupKey,
          title: cell(table, row, 'group_title') || groupKey,
          body: cell(table, row, 'group_body') || null,
          audioUrl: cell(table, row, 'group_audio_url') || null,
          imageUrl: cell(table, row, 'group_image_url') || null,
        })
      }
    }

    planned.push({
      familyId: family.id,
      familyCode: code,
      line: row.line,
      groupKey,
      stem,
      options: opts,
      correct,
      extra: type === 'matching' ? { right: rightOpts } : null,
      type,
      audioUrl: cell(table, row, 'audio_url') || null,
      imageUrl: cell(table, row, 'image_url') || null,
      difficulty,
      explanation: cell(table, row, 'explanation') || null,
      tags: tagList(cell(table, row, 'tags')),
    })
  }

  // Deteksi duplikat: stem setara yang sudah ada di bank (family sama) atau muncul
  // lebih dari sekali di file yang sama. Baris duplikat dilewati dengan peringatan.
  const familyIds = [...new Set(planned.map((q) => q.familyId))]
  const existingRows = familyIds.length
    ? await db
        .select({ familyId: questionBank.familyId, stem: questionBank.stem })
        .from(questionBank)
        .where(inArray(questionBank.familyId, familyIds))
    : []
  const existingKeys = new Set(existingRows.map((row) => `${row.familyId}::${normalizeStem(row.stem)}`))
  const seenKeys = new Set<string>()
  const warnings: ImportIssue[] = []
  const unique: PlannedQuestion[] = []
  for (const question of planned) {
    const key = `${question.familyId}::${normalizeStem(question.stem)}`
    if (existingKeys.has(key)) {
      warnings.push({
        line: question.line,
        family: question.familyCode,
        message: 'Duplikat: soal dengan stem yang sama sudah ada di bank — dilewati',
      })
      continue
    }
    if (seenKeys.has(key)) {
      warnings.push({
        line: question.line,
        family: question.familyCode,
        message: 'Duplikat: stem yang sama muncul lebih dari sekali di file ini — dilewati',
      })
      continue
    }
    seenKeys.add(key)
    unique.push(question)
  }

  const usedGroupKeys = new Set(unique.filter((q) => q.groupKey).map((q) => `${q.familyId}::${q.groupKey}`))
  const groupsToCreate = [...groups.entries()].filter(([id]) => usedGroupKeys.has(id))

  const base: ImportResult = {
    ok: issues.length === 0,
    dryRun,
    families: new Set(unique.map((q) => q.familyId)).size,
    groupsCreated: groupsToCreate.length,
    questionsCreated: unique.length,
    skipped: table.rows.length - unique.length,
    duplicates: planned.length - unique.length,
    issues: issues.slice(0, 100),
    warnings: warnings.slice(0, 100),
  }

  // A dry run reports what *would* happen; a real run refuses partial data so
  // the operator fixes the sheet instead of silently importing half a file.
  if (dryRun || issues.length > 0) return base

  await db.transaction(async (tx) => {
    const groupIdByKey = new Map<string, string>()

    let position = 0
    for (const [id, group] of groupsToCreate) {
      const groupId = newId('grp')
      groupIdByKey.set(id, groupId)
      await tx.insert(questionGroups).values({
        id: groupId,
        familyId: group.familyId,
        title: group.title,
        body: group.body,
        audioUrl: group.audioUrl,
        imageUrl: group.imageUrl,
        position: position++,
      })
    }

    const values = unique.map((question) => ({
      id: newId('qst'),
      familyId: question.familyId,
      groupId: question.groupKey ? groupIdByKey.get(`${question.familyId}::${question.groupKey}`) ?? null : null,
      type: question.type as QuestionType,
      stem: question.stem,
      optionsJson: question.options,
      correctJson: question.correct,
      extraJson: question.extra,
      audioUrl: question.audioUrl,
      imageUrl: question.imageUrl,
      difficulty: question.difficulty,
      explanation: question.explanation,
      tags: question.tags,
    }))

    // Chunked so a 5,000-row sheet doesn't blow past parameter limits.
    for (let i = 0; i < values.length; i += 200) {
      await tx.insert(questionBank).values(values.slice(i, i + 200))
    }
  })

  return base
}

/** Example file the UI offers as a download. */
export function importTemplateCsv(familyCode = 'itp.listening.short'): string {
  const header = [
    'family',
    'group',
    'group_title',
    'group_body',
    'group_audio_url',
    'stem',
    'type',
    'option_a',
    'option_b',
    'option_c',
    'option_d',
    'match_a',
    'match_b',
    'match_c',
    'match_d',
    'correct',
    'difficulty',
    'explanation',
    'tags',
  ]
  // Kolom: family, group, group_title, group_body, group_audio_url, stem, type,
  //         option_a..d, match_a..d, correct, difficulty, explanation, tags
  const rows = [
    header,
    [
      familyCode, '', '', '', '',
      'What does the man suggest the woman do?',
      'mc',
      'Call the registrar', 'Visit the library', 'Postpone the exam', 'Ask for a refund',
      '', '', '', '',
      'B', 'easy', 'The man says she should stop by the library before Friday.', 'campus;advice',
    ],
    [
      familyCode, 'conv-01', 'Conversation: housing',
      'W: I still have not found a place to live.\nM: Have you checked the notice board near the cafeteria?',
      'https://cdn.example.com/audio/conv-01.mp3',
      'Where does the man tell the woman to look?',
      'mc',
      'Near the cafeteria', 'In the library', 'At the housing office', 'Online',
      '', '', '', '',
      'A', 'medium', 'He points her to the notice board near the cafeteria.', 'campus',
    ],
    [
      familyCode, 'conv-01', 'Conversation: housing', '', '',
      'What is the woman problem?',
      'mc',
      'She lost her keys', 'She cannot find housing', 'She missed a class', 'She failed an exam',
      '', '', '', '',
      'B', 'medium', '', 'campus',
    ],
    [
      familyCode, '', '', '', '',
      'The ship arrived [[1]] Rotterdam [[2]] Tuesday morning.',
      'cloze',
      'at', 'on', 'in', 'to',
      '', '', '', '',
      'A|B', 'medium', 'arrive at a city; on a day', 'grammar;cloze',
    ],
    [
      familyCode, '', '', '', '',
      'The vessel left port [[1]] midnight [[2]] a storm warning.',
      'cloze',
      '', '', '', '',
      '', '', '', '',
      'at|after', 'medium', 'Typed gap-fill without a word bank', 'grammar;cloze',
    ],
    [
      familyCode, '', '', '', '',
      'Match each crew member with their main responsibility.',
      'matching',
      'Master', 'Chief Engineer', 'Bosun', 'Cook',
      'Responsible for the main engine', 'Prepares meals', 'In charge of the vessel', 'Supervises the deck crew',
      'A:C,B:A,C:D,D:B', 'medium', 'Columns option_a..d are the left prompts; match_a..d are the right choices', 'vocabulary;matching',
    ],
    [
      familyCode, '', '', '', '',
      'Put the words in the correct order to make a sentence.',
      'ordering',
      'all officers', 'must', 'report', 'to the bridge',
      '', '', '', '',
      'B,A,C,D', 'medium', 'Ordering: correct lists the option keys in the right order', 'grammar;ordering',
    ],
  ]
  return rows
    .map((row) => row.map((value) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)).join(','))
    .join('\n')
}

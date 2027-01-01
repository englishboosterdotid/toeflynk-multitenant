import { and, desc, eq, inArray } from 'drizzle-orm'
import { db } from '../db/client'
import {
  attemptItems,
  attempts,
  examTemplates,
  partFamilies,
  questionBank,
  questionGroups,
  templateParts,
  templateSections,
} from '../db/schema'
import { hmac } from '../lib/crypto'
import { config } from '../config'

export const ALGORITHM_VERSION = 1

export interface BlueprintPart {
  id: string
  familyId: string
  code: string
  name: string
  skill: string
  position: number
  instructions: string | null
  questionCount: number
  groupMode: 'single' | 'passage' | 'conversation' | 'talk'
  groupCount: number
  questionsPerGroup: number
  audioMode: string
  difficultyMix: { easy?: number; medium?: number; hard?: number } | null
  onShortfall: string
}

export interface BlueprintSection {
  id: string
  skill: string
  position: number
  durationMin: number
  instructions: string | null
  parts: BlueprintPart[]
}

export interface ServedGroup {
  id: string
  templatePartId: string
  groupId: string | null
  position: number
  title: string | null
  body: string | null
  audioUrl: string | null
  imageUrl: string | null
}

export interface ServedItem {
  id: string
  templatePartId: string
  groupId: string | null
  questionId: string
  position: number
  groupPosition: number
  optionOrder: string[]
  points: number
}

export interface ServedAttempt {
  blueprint: { templateId: string; sections: BlueprintSection[] }
  groups: ServedGroup[]
  items: ServedItem[]
  warnings: string[]
  totalQuestions: number
  durationMin: number
}

/* PRNG deterministik (mulberry32) — bukan Math.random agar reproducible. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function seedFrom(value: string) {
  let h = 2166136261
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function shuffle<T>(list: T[], rnd: () => number): T[] {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export async function loadBlueprint(templateId: string) {
  const [template] = await db
    .select()
    .from(examTemplates)
    .where(eq(examTemplates.id, templateId))
    .limit(1)
  if (!template) throw new Error('Template ujian tidak ditemukan')

  const sections = await db
    .select()
    .from(templateSections)
    .where(eq(templateSections.templateId, templateId))
    .orderBy(templateSections.position)

  const sectionIds = sections.map((s) => s.id)
  const parts = sectionIds.length
    ? await db
        .select({ part: templateParts, family: partFamilies })
        .from(templateParts)
        .innerJoin(partFamilies, eq(partFamilies.id, templateParts.familyId))
        .where(inArray(templateParts.sectionId, sectionIds))
        .orderBy(templateParts.position)
    : []

  const blueprint: BlueprintSection[] = sections.map((section) => ({
    id: section.id,
    skill: section.skill,
    position: section.position,
    durationMin: section.durationMin,
    instructions: section.instructions,
    parts: parts
      .filter((row) => row.part.sectionId === section.id)
      .map(({ part, family }) => ({
        id: part.id,
        familyId: part.familyId,
        code: family.code,
        name: family.name,
        skill: family.skill,
        position: part.position,
        instructions: part.instructions,
        questionCount: part.questionCount,
        groupMode: part.groupMode as BlueprintPart['groupMode'],
        groupCount: part.groupCount,
        questionsPerGroup: part.questionsPerGroup,
        audioMode: part.audioMode,
        difficultyMix: part.difficultyMixJson ?? null,
        onShortfall: part.onShortfall,
      })),
  }))

  return { template, blueprint }
}

async function recentQuestionIds(userId: string, examType: string, take: number) {
  if (take <= 0) return new Set<string>()
  const recent = await db
    .select({ id: attempts.id })
    .from(attempts)
    .where(and(eq(attempts.userId, userId), eq(attempts.status, 'submitted')))
    .orderBy(desc(attempts.submittedAt))
    .limit(12)

  const ids = recent.map((r) => r.id)
  if (!ids.length) return new Set<string>()

  const rows = await db
    .select({ questionId: attemptItems.questionId })
    .from(attemptItems)
    .innerJoin(attempts, eq(attempts.id, attemptItems.attemptId))
    .where(and(inArray(attemptItems.attemptId, ids), eq(attempts.status, 'submitted')))

  return new Set(rows.map((r) => r.questionId))
}

export async function buildAttempt(params: {
  templateId: string
  seed: string
  userId: string
  examType: string
  excludeLastAttempts?: number
}): Promise<ServedAttempt> {
  const { template, blueprint } = await loadBlueprint(params.templateId)
  const excludeCount = params.excludeLastAttempts ?? 3
  const excluded = await recentQuestionIds(params.userId, params.examType, excludeCount)
  const warnings: string[] = []

  const groups: ServedGroup[] = []
  const items: ServedItem[] = []
  let position = 0
  let groupPosition = 0
  // Prefix unik per attempt agar id item/grup tidak bentrok antar attempt.
  const uid = params.seed.slice(0, 12)

  for (const section of blueprint) {
    for (const part of section.parts) {
      const rnd = mulberry32(seedFrom(`${params.seed}:${part.id}`))
      const bank = await db
        .select()
        .from(questionBank)
        .where(and(eq(questionBank.familyId, part.familyId), eq(questionBank.status, 'active')))

      if (!bank.length) {
        if (part.onShortfall === 'best_effort') {
          warnings.push(`Bank soal kosong untuk ${part.code}`)
          continue
        }
        throw new Error(`Bank soal untuk ${part.code} masih kosong`)
      }

      let pool = bank.filter((q) => !excluded.has(q.id))
      if (pool.length < neededCount(part)) {
        pool = bank // longgarkan eksklusi bila pool kurang
        warnings.push(`Pool ${part.code} terbatas, sebagian soal mungkin berulang`)
      }

      if (part.groupMode === 'single') {
        const selected = shuffle(pool, rnd).slice(0, part.questionCount)
        if (selected.length < part.questionCount && part.onShortfall === 'fail') {
          throw new Error(
            `Soal ${part.code} kurang: butuh ${part.questionCount}, tersedia ${selected.length}`,
          )
        }
        for (const question of selected) {
          items.push(makeItem(question, part.id, question.groupId ?? null, position++, 0, params.seed, uid))
        }
        continue
      }

      const groupRows = await db
        .select()
        .from(questionGroups)
        .where(eq(questionGroups.familyId, part.familyId))

      const usable = groupRows
        .map((group) => ({
          group,
          questions: shuffle(
            pool.filter((q) => q.groupId === group.id),
            rnd,
          ),
        }))
        .filter((row) => row.questions.length > 0)

      const selectedGroups = shuffle(usable, rnd).slice(0, part.groupCount)
      if (selectedGroups.length < part.groupCount && part.onShortfall === 'fail') {
        throw new Error(
          `Grup ${part.code} kurang: butuh ${part.groupCount}, tersedia ${selectedGroups.length}`,
        )
      }

      for (const { group, questions } of selectedGroups) {
        const take = part.questionsPerGroup > 0 ? part.questionsPerGroup : questions.length
        const chosen = questions.slice(0, take)
        if (!chosen.length) continue

        const servedGroupId = `ag_${uid}_${groupPosition}`
        groups.push({
          id: servedGroupId,
          templatePartId: part.id,
          groupId: group.id,
          position: groupPosition,
          title: group.title,
          body: group.body,
          audioUrl: group.audioUrl,
          imageUrl: group.imageUrl,
        })

        chosen.forEach((question, idx) => {
          items.push(makeItem(question, part.id, servedGroupId, position++, idx, params.seed, uid))
        })
        groupPosition++
      }
    }
  }

  const durationMin = blueprint.reduce((sum: number, s: BlueprintSection) => sum + s.durationMin, 0)
  return {
    blueprint: { templateId: template.id, sections: blueprint },
    groups,
    items,
    warnings,
    totalQuestions: items.length,
    durationMin,
  }
}

function neededCount(part: BlueprintPart) {
  return part.groupMode === 'single'
    ? part.questionCount
    : part.groupCount * (part.questionsPerGroup || 1)
}

function makeItem(
  question: typeof questionBank.$inferSelect,
  templatePartId: string,
  groupId: string | null,
  position: number,
  groupPosition: number,
  seed: string,
  uid: string,
): ServedItem {
  const optionKeys = (question.optionsJson ?? []).map((o) => o.key)
  const rnd = mulberry32(seedFrom(hmac(config.sessionSecret, `${seed}:${question.id}`)))
  let optionOrder: string[]
  if (question.type === 'matching' || question.type === 'essay' || question.type === 'speaking') {
    // Kolom kiri matching punya urutan tetap; kolom kanan disimpan di extraJson.
    optionOrder = optionKeys
  } else if (question.type === 'ordering') {
    optionOrder = shuffle(optionKeys, rnd)
    const correct = question.correctJson ?? []
    // Pastikan tampilan awal tidak sama persis dengan urutan benar.
    if (
      optionKeys.length > 1 &&
      correct.length === optionKeys.length &&
      optionOrder.every((key, index) => key === correct[index])
    ) {
      optionOrder = [...optionOrder.slice(1), optionOrder[0]]
    }
  } else {
    optionOrder = shuffle(optionKeys, rnd)
  }
  return {
    id: `ai_${uid}_${position}`,
    templatePartId,
    groupId,
    questionId: question.id,
    position,
    groupPosition,
    optionOrder,
    points: 1,
  }
}

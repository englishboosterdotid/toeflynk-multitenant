/**
 * Analisis butir soal & reliabilitas ujian (diadopsi dari Nalar CBT).
 * - Tingkat kesukaran (difficulty index / p): rata-rata skor proporsional butir.
 * - Daya beda (discrimination / D): selisih p kelompok atas vs bawah (27%).
 * - Reliabilitas: KR-20 untuk butir dikotomi, Cronbach's alpha untuk lainnya.
 * Semua perhitungan murni ada di `analyzeItemSets` supaya mudah diuji.
 */
import { and, asc, eq, inArray } from 'drizzle-orm'
import { db } from '../db/client'
import { answers, attemptItems, attempts, exams, questionBank } from '../db/schema'
import { serializeCsv } from './bank-backup'

export interface StudentItemSet {
  attemptId: string
  items: { questionId: string; score: number; maxPoints: number }[]
}

export interface ItemAnalysisStat {
  questionId: string
  position: number
  type: string
  stem: string
  maxPoints: number
  responses: number
  meanScore: number
  /** Proporsi skor yang diperoleh (0–1). */
  difficulty: number | null
  /** Selisih proporsi benar kelompok atas dan bawah (-1–1). */
  discrimination: number | null
}

export interface ReliabilityResult {
  coefficient: 'kr20' | 'cronbach' | null
  value: number | null
  n: number
  k: number
  meanTotal: number
  sdTotal: number
}

export interface ItemAnalysisResult {
  items: ItemAnalysisStat[]
  reliability: ReliabilityResult
  summary: { attempts: number; items: number; meanTotal: number; sdTotal: number; needsMoreData: boolean }
}

const round = (value: number, digits: number) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function mean(values: number[]) {
  if (!values.length) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

/** Varians sampel (n − 1); 0 bila data kurang dari dua. */
function sampleVariance(values: number[]) {
  if (values.length < 2) return 0
  const avg = mean(values)
  const total = values.reduce((sum, value) => sum + (value - avg) ** 2, 0)
  return total / (values.length - 1)
}

const ratioOf = (item: { score: number; maxPoints: number }) => {
  if (!(item.maxPoints > 0)) return 0
  return Math.min(1, Math.max(0, item.score / item.maxPoints))
}

/** Kelompokkan per item lalu hitung statistik butir + reliabilitas. */
export function analyzeItemSets(sets: StudentItemSet[]): ItemAnalysisResult {
  const validSets = sets.filter((set) => set.items.length > 0 && set.items.some((item) => item.maxPoints > 0))

  const prepared = validSets.map((set) => {
    const byQuestion = new Map<string, { score: number; maxPoints: number }>()
    for (const item of set.items) {
      if (!(item.maxPoints > 0)) continue
      const score = Math.min(item.maxPoints, Math.max(0, item.score))
      const current = byQuestion.get(item.questionId)
      if (current) {
        current.score += score
        current.maxPoints += item.maxPoints
      } else {
        byQuestion.set(item.questionId, { score, maxPoints: item.maxPoints })
      }
    }
    let totalRaw = 0
    let maxTotal = 0
    for (const item of byQuestion.values()) {
      totalRaw += item.score
      maxTotal += item.maxPoints
    }
    return {
      attemptId: set.attemptId,
      byQuestion,
      totalRaw,
      maxTotal,
      ratio: maxTotal > 0 ? totalRaw / maxTotal : 0,
    }
  })

  // Urutan butir mengikuti kemunculan pertama (biasanya urutan posisi di ujian).
  const questionOrder: string[] = []
  const meta = new Map<string, { maxPoints: number }>()
  for (const set of prepared) {
    for (const [questionId, item] of set.byQuestion) {
      if (!meta.has(questionId)) {
        questionOrder.push(questionId)
        meta.set(questionId, { maxPoints: item.maxPoints })
      }
    }
  }

  const items: ItemAnalysisStat[] = questionOrder.map((questionId) => {
    const eligible = prepared.filter((set) => set.byQuestion.has(questionId))
    const ratios = eligible.map((set) => ratioOf(set.byQuestion.get(questionId)!))
    const scores = eligible.map((set) => set.byQuestion.get(questionId)!.score)
    const maxPoints = meta.get(questionId)?.maxPoints ?? 1

    // Daya beda: bagi peserta (yang mengerjakan butir ini) berdasarkan skor total,
    // ambil 27% atas dan 27% bawah.
    let discrimination: number | null = null
    const groupSize = Math.max(1, Math.round(eligible.length * 0.27))
    if (eligible.length >= 4 && groupSize * 2 <= eligible.length) {
      const ranked = [...eligible].sort((a, b) => b.ratio - a.ratio)
      const upper = ranked.slice(0, groupSize).map((set) => ratioOf(set.byQuestion.get(questionId)!))
      const lower = ranked.slice(-groupSize).map((set) => ratioOf(set.byQuestion.get(questionId)!))
      discrimination = round(mean(upper) - mean(lower), 3)
    }

    return {
      questionId,
      position: 0,
      type: '',
      stem: '',
      maxPoints,
      responses: eligible.length,
      meanScore: round(mean(scores), 2),
      difficulty: eligible.length ? round(mean(ratios), 3) : null,
      discrimination,
    }
  })

  // Reliabilitas: butuh minimal 2 butir dan 2 peserta dengan variasi skor.
  const n = prepared.length
  const k = items.length
  const totals = prepared.map((set) => set.totalRaw)
  const meanTotal = round(mean(totals), 2)
  const sdTotal = round(Math.sqrt(sampleVariance(totals)), 3)
  const varTotal = sampleVariance(totals)

  let reliability: ReliabilityResult = { coefficient: null, value: null, n, k, meanTotal, sdTotal }
  if (k >= 2 && n >= 2 && varTotal > 0) {
    const dichotomous = items.every((item) => item.maxPoints <= 1)
    // KR-20 memakai Σ p(1−p); Cronbach memakai varians sampel tiap butir.
    const itemVariability = items.reduce((sum, item) => {
      if (dichotomous) {
        const p = mean(prepared.map((set) => set.byQuestion.get(item.questionId)?.score ?? 0))
        return sum + p * (1 - p)
      }
      const scores = prepared.map((set) => set.byQuestion.get(item.questionId)?.score ?? 0)
      return sum + sampleVariance(scores)
    }, 0)
    const raw = (k / (k - 1)) * (1 - itemVariability / varTotal)
    reliability = {
      coefficient: dichotomous ? 'kr20' : 'cronbach',
      value: Number.isFinite(raw) ? round(raw, 3) : null,
      n,
      k,
      meanTotal,
      sdTotal,
    }
  }

  return {
    items,
    reliability,
    summary: {
      attempts: n,
      items: k,
      meanTotal,
      sdTotal,
      needsMoreData: n < 10 || k < 2,
    },
  }
}

/** Ambil jawaban terberi untuk satu ujian tenant lalu jalankan analisis butir. */
export async function examItemAnalysis(
  tenantId: string,
  examId: string,
  opts: { ignoreFlagged?: boolean } = {},
) {
  const [exam] = await db
    .select({ id: exams.id, title: exams.title, examType: exams.examType })
    .from(exams)
    .where(and(eq(exams.id, examId), eq(exams.tenantId, tenantId)))
    .limit(1)
  if (!exam) return null

  const conditions = [
    eq(attempts.tenantId, tenantId),
    eq(attempts.examId, examId),
    inArray(attempts.status, ['graded', 'submitted']),
  ]
  if (opts.ignoreFlagged) conditions.push(eq(attempts.flagged, false))

  const rows = await db
    .select({
      attemptId: answers.attemptId,
      questionId: answers.questionId,
      scoreRaw: answers.scoreRaw,
      maxPoints: answers.maxPoints,
      pointsSnapshot: attemptItems.pointsSnapshot,
      position: attemptItems.position,
      type: questionBank.type,
      stem: questionBank.stem,
    })
    .from(answers)
    .innerJoin(attempts, eq(attempts.id, answers.attemptId))
    .innerJoin(attemptItems, eq(attemptItems.id, answers.attemptItemId))
    .leftJoin(questionBank, eq(questionBank.id, answers.questionId))
    .where(and(...conditions))
    .orderBy(asc(attemptItems.position))
    .limit(20_000)

  const sets = new Map<string, StudentItemSet>()
  const info = new Map<string, { position: number; type: string; stem: string }>()
  for (const row of rows) {
    const maxPoints = row.maxPoints ?? row.pointsSnapshot ?? 1
    if (!(maxPoints > 0)) continue
    let set = sets.get(row.attemptId)
    if (!set) {
      set = { attemptId: row.attemptId, items: [] }
      sets.set(row.attemptId, set)
    }
    set.items.push({
      questionId: row.questionId,
      score: Math.min(maxPoints, Math.max(0, row.scoreRaw ?? 0)),
      maxPoints,
    })
    if (!info.has(row.questionId)) {
      info.set(row.questionId, {
        position: row.position ?? 0,
        type: row.type ?? 'mc',
        stem: row.stem ?? '',
      })
    }
  }

  const analysis = analyzeItemSets([...sets.values()])
  const items = analysis.items
    .map((item) => ({
      ...item,
      position: info.get(item.questionId)?.position ?? item.position,
      type: info.get(item.questionId)?.type ?? 'mc',
      stem: info.get(item.questionId)?.stem ?? '',
    }))
    .sort((a, b) => a.position - b.position)

  return {
    exam,
    generatedAt: new Date().toISOString(),
    items,
    reliability: analysis.reliability,
    summary: analysis.summary,
  }
}

const difficultyBand = (p: number | null) => (p == null ? '' : p < 0.3 ? 'sulit' : p > 0.7 ? 'mudah' : 'sedang')
const discriminationBand = (d: number | null) =>
  d == null ? '' : d >= 0.4 ? 'baik' : d >= 0.2 ? 'cukup' : d < 0 ? 'perlu revisi' : 'lemah'

/** CSV analisis butir untuk diunduh pengajar. */
export function itemAnalysisCsv(result: NonNullable<Awaited<ReturnType<typeof examItemAnalysis>>>) {
  const headers = [
    'no',
    'question_id',
    'type',
    'stem',
    'responses',
    'mean_score',
    'max_points',
    'difficulty',
    'difficulty_label',
    'discrimination',
    'discrimination_label',
  ]
  const rows = result.items.map((item, index) => [
    index + 1,
    item.questionId,
    item.type,
    item.stem,
    item.responses,
    item.meanScore,
    item.maxPoints,
    item.difficulty ?? '',
    difficultyBand(item.difficulty),
    item.discrimination ?? '',
    discriminationBand(item.discrimination),
  ])
  return serializeCsv(headers, rows)
}

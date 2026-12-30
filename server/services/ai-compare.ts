/**
 * Perbandingan saran band AI vs nilai akhir guru untuk satu ujian.
 *
 * Sumber saran AI: event `ai_suggestion` (tombol "Sarankan skor AI") dan
 * `ai_auto_grade` (auto-grade saat submit). Untuk tiap butir attempt diambil
 * saran terbaru. Nilai guru diambil dari `answers.score_raw / 10` hanya bila
 * jawaban tidak dinilai oleh AI (`graded_by != 'ai'`); jawaban yang dinilai AI
 * dihitung sebagai auto-graded dan belum punya pembanding guru.
 */
import { and, asc, eq, inArray } from 'drizzle-orm'
import { db } from '../db/client'
import { answers as answersTable, attemptEvents, attempts, exams } from '../db/schema'

export interface AiCompareRow {
  attemptId: string
  itemId: string
  aiBand: number
  source: 'suggestion' | 'auto'
  provider: string | null
  model: string | null
  teacherBand: number | null
  gradedBy: string | null
}

export interface AiCompareItem {
  attemptId: string
  itemId: string
  aiBand: number
  teacherBand: number | null
  diff: number | null
  absDiff: number | null
  source: 'suggestion' | 'auto'
  provider: string | null
  model: string | null
  gradedBy: string | null
}

export interface AiCompareSummary {
  totalSuggestions: number
  compared: number
  pendingTeacher: number
  autoGraded: number
  meanAbsDiff: number | null
  withinHalfBand: number
  withinHalfBandRate: number | null
  withinOneBand: number
  withinOneBandRate: number | null
  exact: number
  exactRate: number | null
  items: AiCompareItem[]
}

const round = (value: number, digits: number) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

const rate = (count: number, total: number) => (total > 0 ? round(count / total, 3) : null)

/** Fungsi murni: hitung statistik kesesuaian AI vs guru dari daftar baris. */
export function compareAiVsTeacher(rows: AiCompareRow[]): AiCompareSummary {
  // Simpan saran terbaru per (attemptId, itemId) — baris dianggap urut waktu naik.
  const latest = new Map<string, AiCompareRow>()
  for (const row of rows) latest.set(`${row.attemptId}:${row.itemId}`, row)

  const items: AiCompareItem[] = []
  let compared = 0
  let pendingTeacher = 0
  let autoGraded = 0
  let sumAbs = 0
  let withinHalf = 0
  let withinOne = 0
  let exact = 0

  for (const row of latest.values()) {
    const teacherBand = row.teacherBand
    const diff = teacherBand != null ? round(row.aiBand - teacherBand, 2) : null
    const absDiff = diff != null ? round(Math.abs(diff), 2) : null
    if (teacherBand == null) {
      if (row.gradedBy === 'ai') autoGraded += 1
      else pendingTeacher += 1
    } else if (absDiff != null) {
      compared += 1
      sumAbs += absDiff
      if (absDiff <= 0.5) withinHalf += 1
      if (absDiff <= 1) withinOne += 1
      if (absDiff === 0) exact += 1
    }
    items.push({
      attemptId: row.attemptId,
      itemId: row.itemId,
      aiBand: row.aiBand,
      teacherBand,
      diff,
      absDiff,
      source: row.source,
      provider: row.provider,
      model: row.model,
      gradedBy: row.gradedBy,
    })
  }

  // Selisih terbesar lebih dulu agar ketidaksesuaian mudah ditinjau.
  items.sort((a, b) => (b.absDiff ?? -1) - (a.absDiff ?? -1))

  return {
    totalSuggestions: latest.size,
    compared,
    pendingTeacher,
    autoGraded,
    meanAbsDiff: compared > 0 ? round(sumAbs / compared, 2) : null,
    withinHalfBand: withinHalf,
    withinHalfBandRate: rate(withinHalf, compared),
    withinOneBand: withinOne,
    withinOneBandRate: rate(withinOne, compared),
    exact,
    exactRate: rate(exact, compared),
    items,
  }
}

export async function examAiComparison(tenantId: string, examId: string) {
  const [exam] = await db
    .select({ id: exams.id, title: exams.title })
    .from(exams)
    .where(and(eq(exams.id, examId), eq(exams.tenantId, tenantId)))
    .limit(1)
  if (!exam) return null

  const events = await db
    .select({
      attemptId: attemptEvents.attemptId,
      type: attemptEvents.type,
      payload: attemptEvents.payloadJson,
      at: attemptEvents.at,
    })
    .from(attemptEvents)
    .innerJoin(attempts, eq(attemptEvents.attemptId, attempts.id))
    .where(
      and(
        eq(attempts.tenantId, tenantId),
        eq(attempts.examId, examId),
        inArray(attemptEvents.type, ['ai_suggestion', 'ai_auto_grade']),
      ),
    )
    .orderBy(asc(attemptEvents.at))

  const attemptIds = Array.from(new Set(events.map((e) => e.attemptId)))
  const answerRows = attemptIds.length
    ? await db
        .select({
          attemptId: answersTable.attemptId,
          attemptItemId: answersTable.attemptItemId,
          scoreRaw: answersTable.scoreRaw,
          gradedBy: answersTable.gradedBy,
        })
        .from(answersTable)
        .where(inArray(answersTable.attemptId, attemptIds))
    : []
  const answerMap = new Map(answerRows.map((a) => [`${a.attemptId}:${a.attemptItemId}`, a]))

  const rows: AiCompareRow[] = []
  for (const event of events) {
    const payload = event.payload ?? {}
    const itemId = typeof payload.itemId === 'string' ? payload.itemId : ''
    const bandRaw = payload.band
    const aiBand = typeof bandRaw === 'number' ? bandRaw : Number(bandRaw)
    if (!itemId || !Number.isFinite(aiBand)) continue
    const answer = answerMap.get(`${event.attemptId}:${itemId}`)
    const isAiGraded = answer?.gradedBy === 'ai'
    const teacherBand =
      answer && answer.scoreRaw != null && !isAiGraded ? round(answer.scoreRaw / 10, 2) : null
    rows.push({
      attemptId: event.attemptId,
      itemId,
      aiBand,
      source: event.type === 'ai_auto_grade' ? 'auto' : 'suggestion',
      provider: typeof payload.provider === 'string' ? payload.provider : null,
      model: typeof payload.model === 'string' ? payload.model : null,
      teacherBand,
      gradedBy: answer?.gradedBy ?? null,
    })
  }

  const summary = compareAiVsTeacher(rows)
  return { exam, ...summary }
}

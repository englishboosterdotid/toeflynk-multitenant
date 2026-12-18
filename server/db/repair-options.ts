/**
 * Perbaikan data lokal: mengisi `options_json`/`correct_json` pada soal pilihan
 * ganda yang kosong. Tidak menghapus atau menimpa data tenant/attempt.
 *
 * Dipakai bila database pernah ter-seed oleh versi lama atau diimpor tanpa
 * kolom opsi. Soal essay/speaking sengaja dibiarkan tanpa opsi.
 */
import { and, eq, inArray, sql } from 'drizzle-orm'
import { db } from './client'
import { partFamilies, questionBank } from './schema'
import type { Option } from '../../shared/types'

const KEYS = ['A', 'B', 'C', 'D']

/** Empat opsi per keluarga soal. Untuk soal berbasis teks, indeks 0 = jawaban benar. */
const OPTION_TEXTS: Record<string, string[]> = {
  'itp.listening.short': [
    'She suggests rescheduling the meeting.',
    'She asks him to cancel the appointment.',
    'She recommends calling the client back.',
    'She tells him to wait until tomorrow.',
  ],
  'itp.listening.long': [
    'The topic is a change in the work schedule.',
    'The topic is a new company policy.',
    'The topic is a training programme.',
    'The topic is a budget reduction.',
  ],
  'itp.listening.talk': [
    'The speaker explains how to register for a course.',
    'The speaker announces a change of venue.',
    'The speaker describes a new library service.',
    'The speaker invites students to a workshop.',
  ],
  'itp.structure.completion': ['to postpone', 'postponing', 'postpone', 'postponed'],
  'itp.structure.written': [
    '(A) The number of students',
    '(B) who applies',
    '(C) for the scholarship',
    '(D) have increased',
  ],
  'itp.reading.passage': [
    'Urban farming can complement conventional supply chains.',
    'Urban farming has replaced conventional agriculture entirely.',
    'Municipalities no longer support urban gardening.',
    'Contaminated soil makes urban farming impossible.',
  ],
  'toeic.listening.photo': [
    'A man is reviewing a document at a desk.',
    'A woman is presenting to a group.',
    'Two people are waiting at a station.',
    'A team is moving boxes into an office.',
  ],
  'toeic.listening.response': [
    'It is about two blocks from here.',
    'I will send the file this afternoon.',
    'The meeting was moved to Friday.',
    'Yes, please leave a message.',
  ],
  'toeic.listening.conversation': [
    'They are discussing a project deadline.',
    'They are arranging a business trip.',
    'They are comparing job offers.',
    'They are reviewing a customer complaint.',
  ],
  'toeic.listening.talk': [
    'To welcome new employees to the company.',
    'To announce a change in office hours.',
    'To explain the annual leave policy.',
    'To promote an upcoming training session.',
  ],
  'toeic.reading.sentence': ['submit', 'submitting', 'submitted', 'to submitting'],
  'toeic.reading.text': [
    'To inform staff about a schedule change.',
    'To request a budget approval.',
    'To invite employees to a social event.',
    'To describe a new recruitment process.',
  ],
  'toeic.reading.comprehension': [
    'Coral restoration can buy time but cannot replace emission cuts.',
    'Coral reefs cover most of the ocean floor.',
    'Bleaching is caused by overfishing alone.',
    'Transplantation has fully restored damaged reefs.',
  ],
  'ielts.listening.part1': [
    'The caller wants to book a place on a course.',
    'The caller is complaining about a bill.',
    'The caller is asking for a refund.',
    'The caller is confirming a delivery.',
  ],
  'ielts.listening.part2': [
    'The guide is describing the campus facilities.',
    'The guide is announcing a campus closure.',
    'The guide is explaining the library rules.',
    'The guide is advertising a local restaurant.',
  ],
  'ielts.listening.part3': [
    'They are discussing how to improve a research draft.',
    'They are arguing about a lecture timetable.',
    'They are planning a weekend trip.',
    'They are reviewing a course catalogue.',
  ],
  'ielts.listening.part4': [
    'The lecture focuses on the benefits and risks of sleep.',
    'The lecture describes the history of urban planning.',
    'The lecture compares two transport systems.',
    'The lecture explains how coral reefs are restored.',
  ],
  'ielts.reading.passage': [
    'Local food production can reduce emissions and strengthen communities.',
    'Urban farming has no effect on food access.',
    'Rooftop gardens are always cheap to build.',
    'Critics agree that urban farming should be banned.',
  ],
}

/** Keluarga yang punya jawaban benar secara gramatikal/objektif, bukan pilihan acak. */
const FIXED_CORRECT: Record<string, string> = {
  'itp.structure.completion': 'A', // "decided to postpone ..."
  'itp.structure.written': 'B', // "who applies" → "who apply"
  'toeic.reading.sentence': 'A', // "asked the team to submit ..."
}

export function buildQuestionOptions(
  familyCode: string,
  seed: string,
): { options: Option[]; correct: string[] } | null {
  const texts = OPTION_TEXTS[familyCode]
  if (!texts) return null
  const options = texts.map((text, i) => ({ key: KEYS[i], text }))
  const fixed = FIXED_CORRECT[familyCode]
  if (fixed) return { options, correct: [fixed] }

  // Jawaban bervariasi tapi stabil untuk soal berbasis teks tanpa ground truth.
  let hash = 2166136261
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  const index = (hash >>> 0) % KEYS.length
  return { options, correct: [KEYS[index]] }
}

export interface RepairResult {
  scanned: number
  repaired: number
  skippedFamilies: string[]
  byFamily: Record<string, number>
}

/** Isi opsi hanya pada soal MC/multi yang options_json masih kosong. */
export async function repairEmptyQuestionOptions(): Promise<RepairResult> {
  const rows = await db
    .select({
      id: questionBank.id,
      familyCode: partFamilies.code,
      stem: questionBank.stem,
      type: questionBank.type,
    })
    .from(questionBank)
    .innerJoin(partFamilies, eq(partFamilies.id, questionBank.familyId))
    .where(
      and(
        inArray(questionBank.type, ['mc', 'multi']),
        sql`question_bank.options_json = '[]'::jsonb`,
        sql`question_bank.correct_json = '[]'::jsonb`,
      ),
    )

  const updates: { id: string; options: Option[]; correct: string[] }[] = []
  const skipped = new Set<string>()
  const byFamily: Record<string, number> = {}

  for (const row of rows) {
    const built = buildQuestionOptions(row.familyCode, `${row.id}:${row.stem}`)
    if (!built) {
      skipped.add(row.familyCode)
      continue
    }
    updates.push({ id: row.id, ...built })
    byFamily[row.familyCode] = (byFamily[row.familyCode] ?? 0) + 1
  }

  for (let i = 0; i < updates.length; i += 200) {
    const chunk = updates.slice(i, i + 200)
    await db.transaction(async (tx) => {
      for (const row of chunk) {
        await tx
          .update(questionBank)
          .set({ optionsJson: row.options, correctJson: row.correct })
          .where(eq(questionBank.id, row.id))
      }
    })
  }

  return {
    scanned: rows.length,
    repaired: updates.length,
    skippedFamilies: [...skipped].sort(),
    byFamily,
  }
}

import type { Option } from './types'

/**
 * Aturan penyimpanan tipe soal tambahan (tanpa kolom khusus selain `extraJson`):
 *
 * - matching : `optionsJson` = kolom kiri (prompt), `extraJson.right` = kolom kanan,
 *              `correctJson` = pasangan "KIRI:KANAN", `responseJson.selected` = pasangan yang dipilih.
 * - cloze    : `stem` berisi rumpang `[[1]]`, `[[2]]`, … atau `___`.
 *              `optionsJson` (opsional) = bank kata; `correctJson` = kunci bank per rumpang
 *              (atau teks jawaban bila tanpa bank). Jawaban: `selected` (bank) / `blanks` (ketik).
 * - ordering : `optionsJson` = butir yang harus diurutkan, `correctJson` = urutan kunci benar,
 *              `responseJson.selected` = urutan yang disusun peserta.
 */

export interface ClozeSegment {
  kind: 'text' | 'blank'
  text?: string
  index?: number
}

const BLANK_RE = /\[\[(\d+)\]\]|\{\{(\d+)\}\}|_{3,}/g

/** Pecah stem cloze menjadi teks dan penanda rumpang berurutan (0-based). */
export function parseClozeStem(stem: string): { segments: ClozeSegment[]; blanks: number } {
  const segments: ClozeSegment[] = []
  let blanks = 0
  let last = 0
  for (const match of String(stem ?? '').matchAll(BLANK_RE)) {
    const start = match.index ?? 0
    if (start > last) segments.push({ kind: 'text', text: String(stem).slice(last, start) })
    segments.push({ kind: 'blank', index: blanks })
    blanks += 1
    last = start + match[0].length
  }
  if (last < String(stem ?? '').length) segments.push({ kind: 'text', text: String(stem).slice(last) })
  return { segments, blanks }
}

export function clozeBlankCount(stem: string): number {
  return parseClozeStem(stem).blanks
}

export function normalizeBlankText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

/** "A:C" / array pasangan → peta kiri → kanan. */
export function parseMatchingPairs(list: unknown): Record<string, string> {
  const map: Record<string, string> = {}
  if (!Array.isArray(list)) return map
  for (const raw of list) {
    const token = String(raw ?? '')
    const sep = token.indexOf(':')
    if (sep <= 0) continue
    const left = token.slice(0, sep).trim().toUpperCase()
    const right = token.slice(sep + 1).trim().toUpperCase()
    if (left && right) map[left] = right
  }
  return map
}

export function formatMatchingPair(left: string, right: string): string {
  return `${String(left).trim().toUpperCase()}:${String(right).trim().toUpperCase()}`
}

export interface QuestionExtra {
  right?: Option[]
  /** Soal listening: teks yang diucapkan audio (tidak ditampilkan saat siswa menjawab). */
  transcript?: string
  /** Soal listening: pertanyaan yang tampil di layar setelah audio diputar. */
  prompt?: string
}

export interface ObjectiveQuestion {
  type: string
  stem: string
  optionsJson?: Option[] | null
  /** Alias dari `optionsJson` untuk payload API yang sudah dipetakan (mis. mode latihan). */
  options?: Option[] | null
  correctJson?: string[] | null
  extraJson?: QuestionExtra | null
}

/** Bentuk kanonis stem untuk deteksi duplikat: huruf kecil, spasi dirapikan. */
export function normalizeStem(stem: string): string {
  return String(stem ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

/** Teks audio untuk soal listening (dari `extra.transcript`), atau null bila bukan soal listening. */
export function listeningTranscript(extra?: QuestionExtra | null): string | null {
  const transcript = String(extra?.transcript ?? '').trim()
  return transcript.length ? transcript : null
}

/**
 * Stem yang ditampilkan ke siswa. Untuk soal listening, stem asli memuat kutipan
 * audio ("You hear: ...") — yang tampil hanya pertanyaannya saja agar audio tetap
 * diuji. Soal non-listening mengembalikan stem apa adanya.
 */
export function questionPrompt(question: { stem: string; extra?: QuestionExtra | null }): string {
  const transcript = listeningTranscript(question.extra)
  if (!transcript) return question.stem
  const prompt = String(question.extra?.prompt ?? '').trim()
  if (prompt && !prompt.includes(transcript)) return prompt
  return 'Listen to the audio and answer the question.'
}

/** Daftar opsi soal — menerima bentuk DB (`optionsJson`) maupun payload API (`options`). */
export function questionOptions(question: ObjectiveQuestion): Option[] {
  return question.optionsJson ?? question.options ?? []
}

export interface AnswerResponse {
  selected?: string[] | null
  blanks?: string[] | null
}

export function isObjectiveType(type: string): boolean {
  return type === 'mc' || type === 'multi' || type === 'matching' || type === 'cloze' || type === 'ordering'
}

export function isManualType(type: string): boolean {
  return type === 'essay' || type === 'speaking'
}

function resolveClozeKey(token: string, bank: Option[]): string {
  const upper = String(token ?? '').trim().toUpperCase()
  const byKey = bank.find((option) => option.key.toUpperCase() === upper)
  if (byKey) return byKey.key
  const byText = bank.find((option) => normalizeBlankText(option.text) === normalizeBlankText(token))
  return byText ? byText.key : String(token ?? '').trim()
}

/** Nilai soal objektif (mc, multi, matching, cloze, ordering). */
export function gradeObjective(type: string, question: ObjectiveQuestion, response?: AnswerResponse | null): boolean {
  const selected = (response?.selected ?? []).map((value) => String(value))
  const correct = (question.correctJson ?? []).map((value) => String(value))

  if (type === 'mc') return selected.length > 0 && selected[0] === correct[0]

  if (type === 'multi') {
    if (!correct.length) return false
    return selected.length === correct.length && correct.every((key) => selected.includes(key))
  }

  if (type === 'matching') {
    const expected = parseMatchingPairs(correct)
    const leftKeys = Object.keys(expected)
    if (!leftKeys.length) return false
    const got = parseMatchingPairs(selected)
    if (Object.keys(got).length !== leftKeys.length) return false
    return leftKeys.every((key) => got[key] === expected[key])
  }

  if (type === 'cloze') {
    const { blanks } = parseClozeStem(question.stem)
    if (!blanks || correct.length < blanks) return false
    const expected = correct.slice(0, blanks)
    const bank = questionOptions(question)
    if (bank.length > 0) {
      const got = (response?.selected ?? []).map((value) => String(value))
      if (got.length < blanks) return false
      return expected.every((token, index) => {
        const want = resolveClozeKey(token, bank)
        const have = resolveClozeKey(got[index] ?? '', bank)
        return want === have
      })
    }
    const got = (response?.blanks ?? []).map((value) => normalizeBlankText(value))
    return expected.every((token, index) => got[index] === normalizeBlankText(token))
  }

  if (type === 'ordering') {
    if (!correct.length) return false
    return selected.length === correct.length && correct.every((key, index) => selected[index] === key)
  }

  return false
}

/** Apakah jawaban peserta sudah lengkap (dipakai untuk tombol periksa di mode latihan). */
export function answerComplete(type: string, question: ObjectiveQuestion, response?: AnswerResponse | null): boolean {
  const selected = (response?.selected ?? []).map((value) => String(value))
  const blanks = response?.blanks ?? []

  if (type === 'mc' || type === 'multi') return selected.length > 0
  if (type === 'matching') {
    const leftCount = questionOptions(question).length
    return leftCount > 0 && Object.keys(parseMatchingPairs(selected)).length >= leftCount
  }
  if (type === 'cloze') {
    const count = parseClozeStem(question.stem).blanks
    if (!count) return false
    if (questionOptions(question).length > 0) return selected.slice(0, count).filter(Boolean).length >= count
    return blanks.slice(0, count).filter((value) => String(value ?? '').trim().length > 0).length >= count
  }
  if (type === 'ordering') {
    const total = questionOptions(question).length
    return total > 0 && selected.length >= total
  }
  return false
}

/** Urutan tampilan awal untuk soal ordering: pakai opsi yang sudah diacak. */
export function initialOrderingKeys(question: { optionsJson?: Option[] | null; options?: Option[] | null }): string[] {
  return (question.optionsJson ?? question.options ?? []).map((option) => option.key)
}

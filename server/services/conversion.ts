/**
 * Tabel konversi skor TOEFL ITP & TOEIC L&R.
 *
 * Dirujuk dari metodologi ETS TOEFL ITP Test Taker Handbook dan kurva
 * TOEIC L&R yang dipublikasikan secara umum. Nilai bersifat estimasi untuk
 * keperluan simulasi — bukan tabel resmi ETS.
 *
 * Patokan panjang tes penuh:
 * - TOEFL ITP Listening 50 soal, Structure 40 soal, Reading 50 soal
 * - Skor section 31–68, skor total 310–677 = (L + S + R) × 10 ÷ 3
 * - TOEIC L&R Listening 100 soal, Reading 100 soal, skor 5–495 per section
 */

import { DEFAULT_MARLINS_LEVELS, type MarlinsLevelBand } from '../../shared/constants'

export type ScoreLevel = { level: string; description: string; tone: 'green' | 'blue' | 'amber' | 'orange' | 'red' }
export type { MarlinsLevelBand }

/* ------------------------------ TOEFL ITP ------------------------------ */

export const ITP_FULL_RAW = { listening: 50, structure: 40, reading: 50 } as const

const listeningTable: Record<number, number> = {
  0: 31, 1: 31, 2: 31, 3: 31, 4: 31, 5: 31,
  6: 32, 7: 32, 8: 33, 9: 33, 10: 34,
  11: 34, 12: 35, 13: 36, 14: 37, 15: 38,
  16: 39, 17: 40, 18: 40, 19: 41, 20: 42,
  21: 43, 22: 43, 23: 44, 24: 45, 25: 46,
  26: 47, 27: 48, 28: 49, 29: 50, 30: 50,
  31: 51, 32: 52, 33: 53, 34: 54, 35: 55,
  36: 56, 37: 57, 38: 58, 39: 59, 40: 60,
  41: 61, 42: 62, 43: 63, 44: 64, 45: 65,
  46: 66, 47: 67, 48: 67, 49: 68, 50: 68,
}

const structureTable: Record<number, number> = {
  0: 31, 1: 31, 2: 31, 3: 31, 4: 31,
  5: 31, 6: 32, 7: 32, 8: 33, 9: 33,
  10: 34, 11: 35, 12: 36, 13: 36, 14: 37,
  15: 38, 16: 39, 17: 40, 18: 40, 19: 41,
  20: 42, 21: 43, 22: 44, 23: 44, 24: 45,
  25: 46, 26: 47, 27: 48, 28: 49, 29: 50,
  30: 51, 31: 52, 32: 53, 33: 54, 34: 55,
  35: 56, 36: 57, 37: 58, 38: 59, 39: 60, 40: 68,
}

export const ITP_TABLES = {
  listening: listeningTable,
  structure: structureTable,
  reading: listeningTable,
} as const

/** Map lookup yang siap disimpan ke score_bands.map_json. */
export function itpMap(skill: 'listening' | 'structure' | 'reading'): Record<string, number> {
  const table = ITP_TABLES[skill]
  const out: Record<string, number> = {}
  for (const [raw, scaled] of Object.entries(table)) out[raw] = scaled
  return out
}

export function itpTotal(listening: number, structure: number, reading: number): number {
  const sum = listening + structure + reading
  return Math.min(677, Math.max(310, Math.round((sum * 10) / 3)))
}

export function itpLevel(total: number): ScoreLevel {
  if (total >= 627) return { level: 'Advanced', description: 'Kemampuan bahasa Inggris sangat tinggi', tone: 'green' }
  if (total >= 563) return { level: 'High-Intermediate', description: 'Kemampuan bahasa Inggris kuat', tone: 'blue' }
  if (total >= 500) return { level: 'Intermediate', description: 'Kemampuan bahasa Inggris cukup', tone: 'amber' }
  if (total >= 437) return { level: 'Low-Intermediate', description: 'Perlu peningkatan kemampuan', tone: 'orange' }
  return { level: 'Below Intermediate', description: 'Perlu pengembangan kemampuan dasar', tone: 'red' }
}

/* ------------------------------ TOEIC L&R ------------------------------ */

/** Kurva non-linear: skor tinggi menaik lebih cepat, meniru distribusi ETS. */
export function toeicSectionScore(raw: number, max = 100, skill: 'listening' | 'reading' = 'listening'): number {
  const clamped = Math.max(0, Math.min(max, raw))
  const exponent = skill === 'reading' ? 1.55 : 1.45
  const scaled = 5 + 490 * Math.pow(clamped / max, exponent)
  return Math.round(Math.min(495, Math.max(5, scaled)))
}

export function toeicMap(skill: 'listening' | 'reading', max = 100): Record<string, number> {
  const out: Record<string, number> = {}
  for (let raw = 0; raw <= max; raw += 1) out[String(raw)] = toeicSectionScore(raw, max, skill)
  return out
}

export function toeicTotal(listening: number, reading: number): number {
  return Math.min(990, Math.max(10, listening + reading))
}

export function toeicLevel(total: number): ScoreLevel {
  if (total >= 905) return { level: 'Advanced', description: 'Siap bekerja di lingkungan internasional', tone: 'green' }
  if (total >= 785) return { level: 'High-Intermediate', description: 'Kemampuan kerja bahasa Inggris kuat', tone: 'blue' }
  if (total >= 605) return { level: 'Intermediate', description: 'Cukup untuk kebutuhan kerja', tone: 'amber' }
  if (total >= 405) return { level: 'Low-Intermediate', description: 'Kemampuan dasar untuk komunikasi', tone: 'orange' }
  return { level: 'Beginner', description: 'Perlu pengembangan kemampuan dasar', tone: 'red' }
}

/* -------------------------------- IELTS -------------------------------- */

export function ieltsLevel(band: number): ScoreLevel {
  if (band >= 8) return { level: 'Very Good User', description: 'Penguasaan bahasa sangat baik', tone: 'green' }
  if (band >= 7) return { level: 'Good User', description: 'Penguasaan bahasa baik', tone: 'blue' }
  if (band >= 6) return { level: 'Competent User', description: 'Penguasaan bahasa memadai', tone: 'amber' }
  if (band >= 5) return { level: 'Modest User', description: 'Penguasaan sebagian, banyak kesalahan', tone: 'orange' }
  return { level: 'Limited User', description: 'Kemampuan terbatas pada situasi familiar', tone: 'red' }
}

/* ------------------------------- Marlins ------------------------------- */

const TONES = ['green', 'blue', 'amber', 'orange', 'red'] as const

/**
 * Ambang level Marlins diambil dari `scoring_profiles.config_json.levels`
 * (bisa diubah admin di halaman Skoring). Bila tidak ada, pakai default.
 */
export function marlinsLevelBands(config?: unknown): MarlinsLevelBand[] {
  const raw = (config as { levels?: unknown } | null | undefined)?.levels
  if (!Array.isArray(raw)) return DEFAULT_MARLINS_LEVELS
  const parsed: MarlinsLevelBand[] = []
  for (const item of raw) {
    const row = (item ?? {}) as Partial<MarlinsLevelBand>
    const min = Number(row.min)
    const level = typeof row.level === 'string' ? row.level.trim() : ''
    if (!Number.isFinite(min) || !level) continue
    const tone = TONES.includes(row.tone as (typeof TONES)[number]) ? (row.tone as MarlinsLevelBand['tone']) : 'blue'
    parsed.push({
      min: Math.max(0, Math.min(100, Math.round(min))),
      level: level.slice(0, 60),
      description: typeof row.description === 'string' && row.description.trim() ? row.description.trim().slice(0, 200) : level,
      tone,
    })
  }
  if (!parsed.length) return DEFAULT_MARLINS_LEVELS
  return parsed.sort((a, b) => b.min - a.min)
}

/** Marlins memakai persentase total 0–100; ambang lulus ditentukan perusahaan/flag state. */
export function marlinsLevel(total: number, config?: unknown): ScoreLevel {
  const bands = marlinsLevelBands(config)
  const hit = bands.find((band) => total >= band.min) ?? bands[bands.length - 1]
  return { level: hit.level, description: hit.description, tone: hit.tone }
}

/* ------------------------------- helper ------------------------------- */

export function levelFor(examType: string, total: number | null, band: number | null, config?: unknown): ScoreLevel | null {
  if (examType === 'toefl_itp' && total != null) return itpLevel(total)
  if (examType === 'toeic_lr' && total != null) return toeicLevel(total)
  if (examType === 'ielts_academic' && band != null) return ieltsLevel(band / 10)
  if (examType === 'marlins' && total != null) return marlinsLevel(total, config)
  return null
}

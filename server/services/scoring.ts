import type { ExamType } from '../../shared/types'
import { itpTotal, levelFor, toeicTotal, type ScoreLevel } from './conversion'

export interface ScoringBand {
  partKey: string
  level: string
  rawMin: number
  rawMax: number
  outMin: number
  outMax: number
  mode: string
  mapJson: Record<string, number> | null
}

export interface SectionScore {
  skill: string
  raw: number
  maxRaw: number
  score: number | null
  label: string
}

export interface ScoreOutcome {
  sections: SectionScore[]
  total: number | null
  band: number | null
  level: ScoreLevel | null
  needsManualGrading: boolean
  parts: { partId: string; code: string; name: string; correct: number; total: number }[]
}

/**
 * Konversi raw → scaled.
 *
 * Mode `lookup` memakai tabel yang dikalibrasi untuk tes penuh (mis. Listening
 * 50 soal). Bila attempt memakai tes lebih pendek (simulasi mini), raw
 * diproyeksikan dulu ke skala tes penuh agar hasil tidak jatuh ke nilai minimum.
 */
function convert(raw: number, band: ScoringBand, actualMax?: number): number {
  if (band.mode === 'percentage') {
    const denom = actualMax && actualMax > 0 ? actualMax : band.rawMax
    if (!(denom > 0)) return 0
    return Math.round((raw / denom) * 100)
  }
  if (band.mode === 'lookup' && band.mapJson) {
    const referenceMax = band.rawMax > 0 ? band.rawMax : actualMax ?? 0
    let lookupRaw = raw
    if (actualMax && actualMax > 0 && referenceMax > 0 && actualMax !== referenceMax) {
      lookupRaw = Math.round((raw / actualMax) * referenceMax)
    }

    const keys = Object.keys(band.mapJson)
      .map(Number)
      .filter((key) => Number.isFinite(key))
      .sort((a, b) => a - b)
    if (!keys.length) return band.outMin

    let chosen = keys[0]
    for (const key of keys) if (key <= lookupRaw) chosen = key
    return band.mapJson[String(chosen)] ?? band.outMin
  }
  if (band.rawMax === band.rawMin) return band.outMin
  const ratio = (raw - band.rawMin) / (band.rawMax - band.rawMin)
  return Math.round(band.outMin + ratio * (band.outMax - band.outMin))
}

export function scoreAttempt(params: {
  examType: ExamType
  blueprint: { sections: any[] }
  items: { id: string; templatePartId: string; questionId: string }[]
  answers: Map<string, { correct: boolean; manualScore?: number | null }>
  bands: ScoringBand[]
  manualPending: boolean
  /** configJson profil penilaian (mis. ambang level Marlins). */
  profileConfig?: unknown
}): ScoreOutcome {
  const { blueprint, items, answers, bands } = params
  const parts: ScoreOutcome['parts'] = []
  const sections: SectionScore[] = []
  let needsManualGrading = false

  for (const section of blueprint.sections ?? []) {
    let raw = 0
    let maxRaw = 0
    let manualSum = 0
    let manualCount = 0
    let manualExpected = 0

    for (const part of section.parts ?? []) {
      const partItems = items.filter((i) => i.templatePartId === part.id)
      let correct = 0
      for (const item of partItems) {
        const answer = answers.get(item.questionId)
        if (answer?.correct) correct += 1
        if (answer?.manualScore != null) {
          manualSum += answer.manualScore
          manualCount += 1
        }
      }
      maxRaw += partItems.length
      raw += correct
      parts.push({
        partId: part.id,
        code: part.code,
        name: part.name,
        correct,
        total: partItems.length,
      })
      if (part.skill === 'writing' || part.skill === 'speaking') {
        manualExpected += partItems.length
      }
    }

    if (section.skill === 'writing' || section.skill === 'speaking') {
      if (manualCount < manualExpected) needsManualGrading = true
      const bandRow = bands.find((b) => b.partKey === section.skill && b.level === 'section')
      const bandValue =
        manualCount > 0
          ? Math.round((manualSum / Math.max(manualCount, 1)) * 2) / 2
          : null
      sections.push({
        skill: section.skill,
        raw: manualCount,
        maxRaw: manualExpected,
        score: bandValue != null ? Math.round(bandValue * 10) : null,
        label: bandValue != null ? bandValue.toFixed(1) : 'Menunggu penilaian',
      })
      continue
    }

    const bandRow = bands.find((b) => b.partKey === section.skill && b.level === 'section')
    const isMarlins = params.examType === 'marlins'
    const score = isMarlins && (!bandRow || bandRow.mode !== 'percentage')
      ? maxRaw > 0
        ? Math.round((raw / maxRaw) * 100)
        : 0
      : bandRow
        ? convert(raw, bandRow, maxRaw)
        : null
    sections.push({
      skill: section.skill,
      raw,
      maxRaw,
      score,
      label: score != null ? (isMarlins ? `${score}%` : String(score)) : '-',
    })
  }

  let total: number | null = null
  let band: number | null = null

  const objective = sections.filter((s) => s.score != null)

  if (params.examType === 'toefl_itp') {
    if (objective.length === 3) {
      total = itpTotal(objective[0].score ?? 31, objective[1].score ?? 31, objective[2].score ?? 31)
    }
  } else if (params.examType === 'toeic_lr') {
    if (objective.length === 2) {
      total = toeicTotal(objective[0].score ?? 5, objective[1].score ?? 5)
    }
  } else if (params.examType === 'ielts_academic') {
    if (objective.length > 0 && !needsManualGrading) {
      const avg = objective.reduce((acc, s) => acc + (s.score ?? 0) / 10, 0) / objective.length
      band = Math.round(avg * 2) * 5
    }
  } else if (params.examType === 'marlins') {
    // Persentase total = jumlah benar / jumlah soal (bukan rata-rata persentase section).
    const totalRaw = objective.reduce((sum, section) => sum + section.raw, 0)
    const totalMax = objective.reduce((sum, section) => sum + section.maxRaw, 0)
    if (totalMax > 0) total = Math.round((totalRaw / totalMax) * 100)
  }

  return { sections, total, band, level: levelFor(params.examType, total, band, params.profileConfig), needsManualGrading, parts }
}

export function formatScore(examType: ExamType, outcome: ScoreOutcome): string {
  if (examType === 'ielts_academic') {
    return outcome.band != null ? `Band ${(outcome.band / 10).toFixed(1)}` : 'Belum dinilai'
  }
  if (examType === 'marlins') {
    return outcome.total != null ? `${outcome.total}%` : 'Belum dinilai'
  }
  return outcome.total != null ? String(outcome.total) : 'Belum dinilai'
}

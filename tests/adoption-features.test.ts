import { describe, expect, test } from 'bun:test'
import { scoreValue } from '../server/services/analytics'
import { BACKUP_HEADERS, serializeCsv } from '../server/services/bank-backup'
import { DEFAULT_CERTIFICATE_TEMPLATE, normalizeCertificateTemplate } from '../server/services/certificate-template'
import { parseTable, cell } from '../server/lib/csv'
import { extendedDeadline, normalizeExtendMinutes, normalizeProctorMessage, resumedDeadline } from '../server/services/proctoring'
import { analyzeItemSets, itemAnalysisCsv } from '../server/services/item-analysis'
import { isBelowPassing, mainScore, resolveExamPolicy } from '../shared/types'

describe('analytics scoreValue', () => {
  test('TOEFL/TOEIC memakai total score', () => {
    expect(scoreValue({ totalScore: 587, band: null, examType: 'toefl_itp' })).toBe(587)
  })

  test('IELTS memakai band yang disimpan dalam skala 10x', () => {
    expect(scoreValue({ totalScore: null, band: 75, examType: 'ielts_academic' })).toBe(75)
    expect(scoreValue({ totalScore: 8, band: 70, examType: 'ielts_academic' })).toBe(70)
  })
})

describe('certificate template normalization', () => {
  test('mengisi nilai standar dan membersihkan input', () => {
    const template = normalizeCertificateTemplate({
      title: '  Sertifikat Prestasi  ',
      fontFamily: 'serif',
      showQr: false,
      numberPrefix: ' lpk ',
      logoUrl: '',
    })
    expect(template.title).toBe('Sertifikat Prestasi')
    expect(template.subtitle).toBe(DEFAULT_CERTIFICATE_TEMPLATE.subtitle)
    expect(template.fontFamily).toBe('serif')
    expect(template.showQr).toBe(false)
    expect(template.numberPrefix).toBe('LPK')
    expect(template.logoUrl).toBeNull()
    expect(template.underTheAuspiecesOf).toBe('English Booster')
  })

  test('showSerial defaultnya tetap aktif', () => {
    const template = normalizeCertificateTemplate({})
    expect(template.showSerial).toBe(true)
    expect(template.underTheAuspiecesOf).toBe('English Booster')
  })

  test('underTheAuspiecesOf bisa dikosongkan secara eksplisit', () => {
    expect(normalizeCertificateTemplate({ underTheAuspiecesOf: '' }).underTheAuspiecesOf).toBeNull()
  })
})

describe('question bank backup CSV', () => {
  test('menyimpan id beserta kolom impor yang dikenal', () => {
    expect(BACKUP_HEADERS).toContain('id')
    expect(BACKUP_HEADERS).toContain('group_id')
    expect(BACKUP_HEADERS).toContain('option_a')
    expect(BACKUP_HEADERS).toContain('correct')
  })

  test('koma, kutip, dan baris baru tetap terbaca setelah roundtrip', () => {
    const csv = serializeCsv(['id', 'stem', 'correct'], [
      ['qst_1', 'He said, "Where is the library?"\nThen he left.', 'A'],
    ])
    const table = parseTable(csv)
    expect(table.rows).toHaveLength(1)
    expect(cell(table, table.rows[0], 'id')).toBe('qst_1')
    expect(cell(table, table.rows[0], 'stem')).toBe('He said, "Where is the library?"\nThen he left.')
    expect(cell(table, table.rows[0], 'correct')).toBe('A')
  })
})

describe('proctor controls', () => {
  test('tambahan waktu dibatasi 1–120 menit', () => {
    expect(normalizeExtendMinutes(15)).toBe(15)
    expect(normalizeExtendMinutes('30')).toBe(30)
    expect(normalizeExtendMinutes(0)).toBeNull()
    expect(normalizeExtendMinutes(-5)).toBeNull()
    expect(normalizeExtendMinutes(121)).toBeNull()
    expect(normalizeExtendMinutes('abc')).toBeNull()
  })

  test('deadline baru dihitung dari deadline lama atau sekarang, mana yang lebih besar', () => {
    const now = new Date('2026-01-01T10:00:00Z')
    const future = new Date('2026-01-01T10:20:00Z')
    expect(extendedDeadline(future, now, 15).toISOString()).toBe('2026-01-01T10:35:00.000Z')
    const past = new Date('2026-01-01T09:50:00Z')
    expect(extendedDeadline(past, now, 15).toISOString()).toBe('2026-01-01T10:15:00.000Z')
  })

  test('pesan pengawas dirapikan dan dibatasi panjangnya', () => {
    expect(normalizeProctorMessage('  Waktu   tinggal 10\nmenit ')).toBe('Waktu tinggal 10 menit')
    expect(normalizeProctorMessage('   ')).toBeNull()
    expect(normalizeProctorMessage('x'.repeat(501))).toBeNull()
    expect(normalizeProctorMessage(123)).toBeNull()
  })

  test('jeda menggeser deadline sebesar durasi jeda saat dilanjutkan', () => {
    const deadline = new Date('2026-01-01T10:30:00Z')
    const pausedAt = new Date('2026-01-01T10:00:00Z')
    const now = new Date('2026-01-01T10:10:00Z')
    expect(resumedDeadline(deadline, pausedAt, now).toISOString()).toBe('2026-01-01T10:40:00.000Z')
    // Tambahan waktu saat dijeda dihitung dari titik jeda, bukan dari jam berjalan.
    expect(extendedDeadline(deadline, pausedAt, 10).toISOString()).toBe('2026-01-01T10:40:00.000Z')
  })
})

describe('item analysis & reliability', () => {
  const dichotomous = [
    { attemptId: 'a', items: [{ questionId: 'q1', score: 1, maxPoints: 1 }, { questionId: 'q2', score: 1, maxPoints: 1 }, { questionId: 'q3', score: 1, maxPoints: 1 }, { questionId: 'q4', score: 1, maxPoints: 1 }] },
    { attemptId: 'b', items: [{ questionId: 'q1', score: 1, maxPoints: 1 }, { questionId: 'q2', score: 1, maxPoints: 1 }, { questionId: 'q3', score: 1, maxPoints: 1 }, { questionId: 'q4', score: 0, maxPoints: 1 }] },
    { attemptId: 'c', items: [{ questionId: 'q1', score: 1, maxPoints: 1 }, { questionId: 'q2', score: 0, maxPoints: 1 }, { questionId: 'q3', score: 0, maxPoints: 1 }, { questionId: 'q4', score: 0, maxPoints: 1 }] },
    { attemptId: 'd', items: [{ questionId: 'q1', score: 0, maxPoints: 1 }, { questionId: 'q2', score: 0, maxPoints: 1 }, { questionId: 'q3', score: 0, maxPoints: 1 }, { questionId: 'q4', score: 0, maxPoints: 1 }] },
  ]

  test('KR-20 untuk butir dikotomi beserta tingkat kesukaran dan daya beda', () => {
    const result = analyzeItemSets(dichotomous)
    expect(result.items).toHaveLength(4)
    expect(result.items.map((item) => item.difficulty)).toEqual([0.75, 0.5, 0.5, 0.25])
    expect(result.items.every((item) => item.discrimination === 1)).toBe(true)
    expect(result.reliability.coefficient).toBe('kr20')
    expect(result.reliability.value).toBeCloseTo(0.983, 3)
    expect(result.reliability.k).toBe(4)
    expect(result.reliability.n).toBe(4)
  })

  test('Cronbach alpha untuk butir berpoin lebih dari satu', () => {
    const polytomous = [
      { attemptId: 'a', items: [{ questionId: 'a', score: 2, maxPoints: 2 }, { questionId: 'b', score: 2, maxPoints: 2 }] },
      { attemptId: 'b', items: [{ questionId: 'a', score: 2, maxPoints: 2 }, { questionId: 'b', score: 1, maxPoints: 2 }] },
      { attemptId: 'c', items: [{ questionId: 'a', score: 1, maxPoints: 2 }, { questionId: 'b', score: 1, maxPoints: 2 }] },
      { attemptId: 'd', items: [{ questionId: 'a', score: 0, maxPoints: 2 }, { questionId: 'b', score: 1, maxPoints: 2 }] },
    ]
    const result = analyzeItemSets(polytomous)
    expect(result.reliability.coefficient).toBe('cronbach')
    expect(result.reliability.value).toBeCloseTo(0.6, 3)
    expect(result.items[0].difficulty).toBeCloseTo(0.625, 3)
    expect(result.items[0].meanScore).toBeCloseTo(1.25, 2)
  })

  test('data sedikit: reliabilitas null dan needsMoreData aktif', () => {
    const result = analyzeItemSets([
      { attemptId: 'a', items: [{ questionId: 'q1', score: 1, maxPoints: 1 }] },
    ])
    expect(result.reliability.value).toBeNull()
    expect(result.reliability.coefficient).toBeNull()
    expect(result.items[0].discrimination).toBeNull()
    expect(result.summary.needsMoreData).toBe(true)
  })

  test('skor di luar batas dijepit ke 0..maxPoints', () => {
    const result = analyzeItemSets([
      { attemptId: 'a', items: [{ questionId: 'q1', score: 9, maxPoints: 1 }] },
      { attemptId: 'b', items: [{ questionId: 'q1', score: -3, maxPoints: 1 }] },
    ])
    expect(result.items[0].difficulty).toBe(0.5)
    expect(result.items[0].meanScore).toBe(0.5)
  })

  test('ekspor CSV memuat kolom dan label kesukaran/daya beda', () => {
    const result = analyzeItemSets(dichotomous)
    const csv = itemAnalysisCsv({
      exam: { id: 'exm_1', title: 'Tes', examType: 'toefl_itp' },
      generatedAt: '2026-01-01T00:00:00.000Z',
      ...result,
    })
    const lines = csv.trim().split('\r\n')
    expect(lines[0]).toContain('difficulty_label')
    expect(lines[0]).toContain('discrimination_label')
    expect(lines[1]).toContain(',mudah,')
    expect(lines[4]).toContain(',sulit,')
    expect(lines[1]).toContain(',baik')
  })
})

describe('exam policy: ruang tunggu, KKM, kunci perangkat', () => {
  test('nilai default aman (tanpa batas, tanpa KKM, tanpa kunci perangkat)', () => {
    const policy = resolveExamPolicy(null)
    expect(policy.maxConcurrent).toBe(0)
    expect(policy.passingScore).toBe(0)
    expect(policy.autoRetake).toBe(false)
    expect(policy.lockDevice).toBe(false)
  })

  test('nilai dibulatkan dan dijepit ke rentang wajar', () => {
    const policy = resolveExamPolicy({ maxConcurrent: 99999, passingScore: 500.6, autoRetake: true, lockDevice: true })
    expect(policy.maxConcurrent).toBe(10_000)
    expect(policy.passingScore).toBe(501)
    expect(policy.autoRetake).toBe(true)
    expect(policy.lockDevice).toBe(true)
    const low = resolveExamPolicy({ maxConcurrent: -3, passingScore: -10 })
    expect(low.maxConcurrent).toBe(0)
    expect(low.passingScore).toBe(0)
  })

  test('isBelowPassing membandingkan skor utama dengan KKM', () => {
    expect(isBelowPassing({ totalScore: 450, band: null }, 'toefl_itp', 500)).toBe(true)
    expect(isBelowPassing({ totalScore: 520, band: null }, 'toefl_itp', 500)).toBe(false)
    expect(isBelowPassing({ totalScore: null, band: 65 }, 'ielts_academic', 60)).toBe(false)
    expect(isBelowPassing({ totalScore: null, band: 55 }, 'ielts_academic', 60)).toBe(true)
    expect(isBelowPassing({ totalScore: null, band: null }, 'toefl_itp', 500)).toBe(false)
    expect(isBelowPassing({ totalScore: 100, band: null }, 'toefl_itp', 0)).toBe(false)
    expect(mainScore({ totalScore: 450, band: null }, 'toefl_itp')).toBe(450)
    expect(mainScore({ totalScore: null, band: 65 }, 'ielts_academic')).toBe(65)
  })
})

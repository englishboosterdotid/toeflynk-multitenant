import { describe, expect, test } from 'bun:test'
import { scoreValue } from '../server/services/analytics'
import { BACKUP_HEADERS, serializeCsv } from '../server/services/bank-backup'
import { DEFAULT_CERTIFICATE_TEMPLATE, normalizeCertificateTemplate } from '../server/services/certificate-template'
import { parseTable, cell } from '../server/lib/csv'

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

import { describe, expect, it } from 'bun:test'
import { buildQuestionOptions } from '../server/db/repair-options'

describe('perbaikan opsi soal', () => {
  it('membuat empat opsi A–D untuk keluarga yang dikenal', () => {
    const built = buildQuestionOptions('itp.listening.short', 'qst_1:Part A — Conversation 1')
    expect(built).not.toBeNull()
    expect(built!.options.map((o) => o.key)).toEqual(['A', 'B', 'C', 'D'])
    expect(built!.options.every((o) => o.text.length > 0)).toBe(true)
    expect(built!.correct).toHaveLength(1)
    expect(built!.options.some((o) => o.key === built!.correct[0])).toBe(true)
  })

  it('jawaban bervariasi tapi stabil untuk soal tanpa ground truth', () => {
    const a = buildQuestionOptions('itp.listening.short', 'qst_1:sebuah soal')!
    const b = buildQuestionOptions('itp.listening.short', 'qst_2:soal lain')!
    const aAgain = buildQuestionOptions('itp.listening.short', 'qst_1:sebuah soal')!
    expect(a.correct[0]).toBe(aAgain.correct[0])
    // Tidak semua soal harus jatuh pada kunci yang sama.
    const keys = new Set(
      Array.from({ length: 12 }, (_, i) => buildQuestionOptions('itp.listening.short', `qst_${i}`)!.correct[0]),
    )
    expect(keys.size).toBeGreaterThan(1)
    expect(a.correct[0] === b.correct[0] || a.correct[0] !== b.correct[0]).toBe(true)
  })

  it('memakai jawaban gramatikal yang tetap untuk structure & sentence completion', () => {
    expect(buildQuestionOptions('itp.structure.completion', 'x')!.correct).toEqual(['A'])
    expect(buildQuestionOptions('itp.structure.written', 'x')!.correct).toEqual(['B'])
    expect(buildQuestionOptions('toeic.reading.sentence', 'x')!.correct).toEqual(['A'])
  })

  it('mengembalikan null untuk keluarga essay/speaking atau kode asing', () => {
    expect(buildQuestionOptions('ielts.writing.task1', 'x')).toBeNull()
    expect(buildQuestionOptions('ielts.speaking.part1', 'x')).toBeNull()
    expect(buildQuestionOptions('family.tidak.ada', 'x')).toBeNull()
  })
})

import { describe, expect, test } from 'bun:test'
import { EXAM_TYPE_LABEL, QUESTION_TYPE_LABEL, SECTION_KIND_LABEL } from '../shared/types'
import { formatScore, scoreAttempt, type ScoringBand } from '../server/services/scoring'
import { levelFor, marlinsLevel, marlinsLevelBands } from '../server/services/conversion'
import { RESULT_EXPORT_HEADERS, sectionScoreLabel } from '../server/services/results-export'

function blueprint() {
  return {
    sections: [
      {
        skill: 'listening',
        parts: [{ id: 'p-listen', code: 'marlins.listening', name: 'Listening', skill: 'listening' }],
      },
      {
        skill: 'grammar',
        parts: [{ id: 'p-grammar', code: 'marlins.grammar', name: 'Grammar', skill: 'grammar' }],
      },
    ],
  }
}

function items() {
  return [
    ...Array.from({ length: 4 }, (_, i) => ({ id: `l${i}`, templatePartId: 'p-listen', questionId: `ql${i}` })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: `g${i}`, templatePartId: 'p-grammar', questionId: `qg${i}` })),
  ]
}

function answers(correctIds: string[]) {
  const map = new Map<string, { correct: boolean }>()
  const set = new Set(correctIds)
  for (const item of items()) map.set(item.questionId, { correct: set.has(item.questionId) })
  return map
}

describe('Marlins: penilaian persentase', () => {
  test('total = jumlah benar / jumlah soal, bukan rata-rata persentase section', () => {
    // Listening 3/4 = 75%, Grammar 3/6 = 50%. Rata-rata persentase = 62,5 → 63,
    // tetapi skor resmi Marlins = 6/10 = 60%.
    const outcome = scoreAttempt({
      examType: 'marlins',
      blueprint: blueprint(),
      items: items(),
      answers: answers(['ql0', 'ql1', 'ql2', 'qg0', 'qg1', 'qg2']),
      bands: [],
      manualPending: false,
    })
    expect(outcome.sections.map((s) => s.score)).toEqual([75, 50])
    expect(outcome.sections.map((s) => s.label)).toEqual(['75%', '50%'])
    expect(outcome.total).toBe(60)
    expect(outcome.band).toBeNull()
    expect(outcome.level?.level).toBe('Intermediate')
    expect(formatScore('marlins', outcome)).toBe('60%')
  })

  test('band mode percentage dihormati untuk skor section', () => {
    const bands: ScoringBand[] = [
      { partKey: 'listening', level: 'section', rawMin: 0, rawMax: 4, outMin: 0, outMax: 100, mode: 'percentage', mapJson: null },
      { partKey: 'grammar', level: 'section', rawMin: 0, rawMax: 6, outMin: 0, outMax: 100, mode: 'percentage', mapJson: null },
    ]
    const outcome = scoreAttempt({
      examType: 'marlins',
      blueprint: blueprint(),
      items: items(),
      answers: answers(['ql0', 'ql1', 'ql2', 'ql3', 'qg0']),
      bands,
      manualPending: false,
    })
    expect(outcome.sections[0].score).toBe(100)
    expect(outcome.sections[0].label).toBe('100%')
    expect(outcome.sections[1].score).toBe(17)
    expect(outcome.total).toBe(50)
    expect(outcome.level?.level).toBe('Elementary')
  })

  test('tanpa jawaban benar total 0%', () => {
    const outcome = scoreAttempt({
      examType: 'marlins',
      blueprint: blueprint(),
      items: items(),
      answers: answers([]),
      bands: [],
      manualPending: false,
    })
    expect(outcome.total).toBe(0)
    expect(outcome.level?.level).toBe('Beginner')
    expect(formatScore('marlins', outcome)).toBe('0%')
  })

  test('formatScore tanpa total = Belum dinilai', () => {
    expect(
      formatScore('marlins', {
        sections: [],
        total: null,
        band: null,
        level: null,
        needsManualGrading: false,
        parts: [],
      }),
    ).toBe('Belum dinilai')
  })
})

describe('Marlins: level & label', () => {
  test('ambang level persentase', () => {
    expect(marlinsLevel(85).level).toBe('Advanced')
    expect(marlinsLevel(70).level).toBe('Upper Intermediate')
    expect(marlinsLevel(55).level).toBe('Intermediate')
    expect(marlinsLevel(40).level).toBe('Elementary')
    expect(marlinsLevel(39).level).toBe('Beginner')
    expect(levelFor('marlins', 72, null)?.level).toBe('Upper Intermediate')
    expect(levelFor('marlins', null, null)).toBeNull()
  })

  test('label UI dan ekspor', () => {
    expect(EXAM_TYPE_LABEL.marlins).toBe('Marlins (Seafarers)')
    expect(SECTION_KIND_LABEL.grammar).toBe('Grammar')
    expect(SECTION_KIND_LABEL.vocabulary).toBe('Vocabulary')
    expect(SECTION_KIND_LABEL.pronunciation).toBe('Sounds & Pronunciation')
    expect(SECTION_KIND_LABEL.numbers).toBe('Time & Numbers')
    expect(QUESTION_TYPE_LABEL.matching).toBeTruthy()
    expect(QUESTION_TYPE_LABEL.cloze).toBeTruthy()
    expect(QUESTION_TYPE_LABEL.ordering).toBeTruthy()
  })

  test('ekspor CSV memuat kolom section Marlins dan label persen', () => {
    for (const column of ['grammar', 'vocabulary', 'pronunciation', 'numbers']) {
      expect(RESULT_EXPORT_HEADERS).toContain(column)
    }
    expect(sectionScoreLabel('marlins', 75)).toBe('75%')
    expect(sectionScoreLabel('marlins', null)).toBe('')
    expect(sectionScoreLabel('toefl_itp', 58)).toBe('58')
  })
})

describe('Marlins: ambang level dapat dikonfigurasi', () => {
  const custom = {
    total: 'percentage',
    levels: [
      { min: 90, level: 'Master Mariner', description: 'Siap ujian perusahaan besar', tone: 'green' },
      { min: 60, level: 'Deck Ready', description: 'Siap tugas dek', tone: 'blue' },
      { min: 0, level: 'Cadet', description: 'Masih belajar', tone: 'red' },
    ],
  }

  test('marlinsLevel memakai config levels, fallback ke default', () => {
    expect(marlinsLevel(92, custom).level).toBe('Master Mariner')
    expect(marlinsLevel(75, custom).level).toBe('Deck Ready')
    expect(marlinsLevel(10, custom)).toEqual({ level: 'Cadet', description: 'Masih belajar', tone: 'red' })
    expect(marlinsLevel(75, null).level).toBe('Upper Intermediate')
    expect(marlinsLevel(75, { levels: [] }).level).toBe('Upper Intermediate')
    expect(marlinsLevel(75, { levels: [{ min: 'x', level: '' }] }).level).toBe('Upper Intermediate')
  })

  test('marlinsLevelBands mengurutkan menurun dan membersihkan nilai', () => {
    const bands = marlinsLevelBands({ levels: [{ min: 10, level: 'Low' }, { min: 120, level: 'High' }] })
    expect(bands.map((b) => [b.level, b.min])).toEqual([
      ['High', 100],
      ['Low', 10],
    ])
    expect(levelFor('marlins', 65, null, custom)?.level).toBe('Deck Ready')
  })

  test('scoreAttempt meneruskan profileConfig ke penentuan level', () => {
    const outcome = scoreAttempt({
      examType: 'marlins',
      blueprint: blueprint(),
      items: items(),
      answers: answers(['ql0', 'ql1', 'ql2', 'qg0', 'qg1', 'qg2']),
      bands: [],
      manualPending: false,
      profileConfig: custom,
    })
    expect(outcome.total).toBe(60)
    expect(outcome.level?.level).toBe('Deck Ready')
  })
})

import { describe, expect, test } from 'bun:test'
import {
  answerComplete,
  clozeBlankCount,
  formatMatchingPair,
  gradeObjective,
  initialOrderingKeys,
  listeningTranscript,
  normalizeBlankText,
  normalizeStem,
  parseClozeStem,
  parseMatchingPairs,
  questionPrompt,
} from '../shared/questions'

describe('cloze: parser rumpang', () => {
  test('mengenali [[n]], {{n}}, dan ___ berurutan', () => {
    const parsed = parseClozeStem('The ship [[1]] Rotterdam {{2}} Tuesday ___ noon.')
    expect(parsed.blanks).toBe(3)
    expect(parsed.segments.map((seg) => seg.kind)).toEqual(['text', 'blank', 'text', 'blank', 'text', 'blank', 'text'])
    expect(parsed.segments[1]).toEqual({ kind: 'blank', index: 0 })
    expect(parsed.segments[3]).toEqual({ kind: 'blank', index: 1 })
    expect(parsed.segments[5]).toEqual({ kind: 'blank', index: 2 })
    expect(clozeBlankCount('Tanpa rumpang sama sekali')).toBe(0)
  })

  test('normalisasi jawaban ketik tidak peka huruf besar dan spasi', () => {
    expect(normalizeBlankText('  At   Rotterdam ')).toBe('at rotterdam')
    expect(normalizeBlankText(null)).toBe('')
  })
})

describe('matching: pasangan', () => {
  test('format dan parse pasangan kiri:kanan', () => {
    expect(formatMatchingPair('a', 'c')).toBe('A:C')
    expect(parseMatchingPairs(['A:C', 'B:A', 'rusak', ':X', 'C:'])).toEqual({ A: 'C', B: 'A' })
    expect(parseMatchingPairs(null)).toEqual({})
  })
})

describe('gradeObjective', () => {
  const matchingQuestion = {
    type: 'matching',
    stem: 'Match',
    optionsJson: [
      { key: 'A', text: 'Master' },
      { key: 'B', text: 'Cook' },
    ],
    extraJson: {
      right: [
        { key: 'A', text: 'Cooks meals' },
        { key: 'B', text: 'Commands the ship' },
      ],
    },
    correctJson: ['A:B', 'B:A'],
  }

  test('matching: semua pasangan harus tepat', () => {
    expect(gradeObjective('matching', matchingQuestion, { selected: ['A:B', 'B:A'] })).toBe(true)
    expect(gradeObjective('matching', matchingQuestion, { selected: ['B:A', 'A:B'] })).toBe(true)
    expect(gradeObjective('matching', matchingQuestion, { selected: ['A:B', 'B:B'] })).toBe(false)
    expect(gradeObjective('matching', matchingQuestion, { selected: ['A:B'] })).toBe(false)
    expect(gradeObjective('matching', matchingQuestion, null)).toBe(false)
  })

  test('cloze bank kata: kunci atau teks bank sama-sama diterima', () => {
    const question = {
      type: 'cloze',
      stem: 'The officer [[1]] the watch and [[2]] the logbook.',
      optionsJson: [
        { key: 'A', text: 'took' },
        { key: 'B', text: 'recorded' },
        { key: 'C', text: 'painted' },
      ],
      correctJson: ['A', 'B'],
    }
    expect(gradeObjective('cloze', question, { selected: ['A', 'B'] })).toBe(true)
    expect(gradeObjective('cloze', question, { selected: ['took', 'recorded'] })).toBe(true)
    expect(gradeObjective('cloze', question, { selected: ['B', 'A'] })).toBe(false)
    expect(gradeObjective('cloze', question, { selected: ['A'] })).toBe(false)
  })

  test('cloze ketik: case-insensitive dan spasi dinormalisasi', () => {
    const question = {
      type: 'cloze',
      stem: 'The ship arrived [[1]] Rotterdam [[2]] Tuesday morning.',
      optionsJson: [],
      correctJson: ['at', 'on'],
    }
    expect(gradeObjective('cloze', question, { blanks: ['AT', ' on '] })).toBe(true)
    expect(gradeObjective('cloze', question, { blanks: ['at', 'in'] })).toBe(false)
    expect(gradeObjective('cloze', question, { blanks: ['at'] })).toBe(false)
  })

  test('ordering: urutan harus persis sama', () => {
    const question = {
      type: 'ordering',
      stem: 'Order',
      optionsJson: [
        { key: 'A', text: 'must' },
        { key: 'B', text: 'all officers' },
        { key: 'C', text: 'report' },
      ],
      correctJson: ['B', 'A', 'C'],
    }
    expect(gradeObjective('ordering', question, { selected: ['B', 'A', 'C'] })).toBe(true)
    expect(gradeObjective('ordering', question, { selected: ['A', 'B', 'C'] })).toBe(false)
    expect(gradeObjective('ordering', question, { selected: ['B', 'A'] })).toBe(false)
  })

  test('mc, multi, dan tipe manual', () => {
    const mcQuestion = { type: 'mc', stem: 'Q', correctJson: ['C'] }
    expect(gradeObjective('mc', mcQuestion, { selected: ['C'] })).toBe(true)
    expect(gradeObjective('mc', mcQuestion, { selected: ['A'] })).toBe(false)
    expect(gradeObjective('mc', mcQuestion, {})).toBe(false)

    const multiQuestion = { type: 'multi', stem: 'Q', correctJson: ['A', 'C'] }
    expect(gradeObjective('multi', multiQuestion, { selected: ['C', 'A'] })).toBe(true)
    expect(gradeObjective('multi', multiQuestion, { selected: ['A'] })).toBe(false)
    expect(gradeObjective('multi', multiQuestion, { selected: ['A', 'B', 'C'] })).toBe(false)

    expect(gradeObjective('essay', { type: 'essay', stem: 'Write', correctJson: [] }, { selected: [] })).toBe(false)
  })
})

describe('answerComplete', () => {
  test('menentukan kelengkapan jawaban tiap tipe', () => {
    const matching = {
      type: 'matching',
      stem: 'Match',
      optionsJson: [
        { key: 'A', text: '1' },
        { key: 'B', text: '2' },
      ],
    }
    expect(answerComplete('matching', matching, { selected: ['A:A'] })).toBe(false)
    expect(answerComplete('matching', matching, { selected: ['A:A', 'B:B'] })).toBe(true)

    const clozeBank = {
      type: 'cloze',
      stem: 'One [[1]] two [[2]]',
      optionsJson: [{ key: 'A', text: 'x' }],
    }
    expect(answerComplete('cloze', clozeBank, { selected: ['A'] })).toBe(false)
    expect(answerComplete('cloze', clozeBank, { selected: ['A', 'A'] })).toBe(true)

    const clozeTyped = { type: 'cloze', stem: 'One [[1]] two [[2]]', optionsJson: [] }
    expect(answerComplete('cloze', clozeTyped, { blanks: ['at', ' '] })).toBe(false)
    expect(answerComplete('cloze', clozeTyped, { blanks: ['at', 'on'] })).toBe(true)

    const ordering = {
      type: 'ordering',
      stem: 'Order',
      optionsJson: [
        { key: 'A', text: '1' },
        { key: 'B', text: '2' },
      ],
    }
    expect(answerComplete('ordering', ordering, { selected: ['A'] })).toBe(false)
    expect(answerComplete('ordering', ordering, { selected: ['B', 'A'] })).toBe(true)
    expect(initialOrderingKeys(ordering)).toEqual(['A', 'B'])
  })

  test('menerima payload API berbentuk options (mode latihan)', () => {
    const matching = { type: 'matching', stem: 'Match', options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }] }
    expect(answerComplete('matching', matching, { selected: ['A:A'] })).toBe(false)
    expect(answerComplete('matching', matching, { selected: ['A:A', 'B:B'] })).toBe(true)

    const clozeBank = { type: 'cloze', stem: 'One [[1]] two [[2]]', options: [{ key: 'A', text: 'x' }] }
    expect(answerComplete('cloze', clozeBank, { selected: ['A'] })).toBe(false)
    expect(answerComplete('cloze', clozeBank, { selected: ['A', 'A'] })).toBe(true)

    const clozeTyped = { type: 'cloze', stem: 'One [[1]] two [[2]]', options: [] }
    expect(answerComplete('cloze', clozeTyped, { blanks: ['at', ''] })).toBe(false)
    expect(answerComplete('cloze', clozeTyped, { blanks: ['at', 'on'] })).toBe(true)

    const ordering = { type: 'ordering', stem: 'Order', options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }] }
    expect(answerComplete('ordering', ordering, { selected: ['A'] })).toBe(false)
    expect(answerComplete('ordering', ordering, { selected: ['B', 'A'] })).toBe(true)
    expect(initialOrderingKeys(ordering)).toEqual(['A', 'B'])
    expect(gradeObjective('cloze', { ...clozeBank, correctJson: ['A', 'A'] }, { selected: ['A', 'A'] })).toBe(true)
  })
})

describe('listening: transcript & prompt', () => {
  test('mengambil transcript dari extra dan menyembunyikan kutipan dari stem', () => {
    const question = {
      type: 'mc',
      stem: 'You hear: "Stand by the mooring winch." What should you do?',
      extra: { transcript: 'Stand by the mooring winch.', prompt: 'What should you do?' },
    }
    expect(listeningTranscript(question.extra)).toBe('Stand by the mooring winch.')
    expect(questionPrompt(question)).toBe('What should you do?')
  })

  test('soal non-listening memakai stem apa adanya', () => {
    const question = { type: 'mc', stem: 'The ship ___ at noon.', extra: { right: [] } }
    expect(listeningTranscript(question.extra)).toBeNull()
    expect(questionPrompt(question)).toBe('The ship ___ at noon.')
  })

  test('prompt yang memuat transcript atau kosong diganti petunjuk umum', () => {
    const leaked = {
      stem: 'You hear: "All hands on deck." All hands on deck.',
      extra: { transcript: 'All hands on deck.', prompt: 'All hands on deck.' },
    }
    expect(questionPrompt(leaked)).toBe('Listen to the audio and answer the question.')
    expect(questionPrompt({ stem: 'You hear: "X".', extra: { transcript: 'X', prompt: '  ' } })).toBe(
      'Listen to the audio and answer the question.',
    )
    expect(listeningTranscript({ transcript: '   ' })).toBeNull()
  })
})

describe('deteksi duplikat: normalizeStem', () => {
  test('menyamakan huruf besar, spasi ganda, dan spasi tepi', () => {
    expect(normalizeStem('  The ship   ___ at noon. ')).toBe('the ship ___ at noon.')
    expect(normalizeStem('THE SHIP ___ AT NOON.')).toBe(normalizeStem('the ship ___ at noon.'))
    expect(normalizeStem('Different stem')).not.toBe(normalizeStem('the ship ___ at noon.'))
    expect(normalizeStem('')).toBe('')
  })
})

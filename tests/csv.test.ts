import { describe, expect, test } from 'bun:test'
import { cell, parseCsv, parseTable } from '../server/lib/csv'

describe('parseCsv', () => {
  test('baris dan kolom sederhana', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  test('koma di dalam tanda kutip tidak memecah kolom', () => {
    expect(parseCsv('soal,pilihan\n"Jakarta, Indonesia",A')).toEqual([
      ['soal', 'pilihan'],
      ['Jakarta, Indonesia', 'A'],
    ])
  })

  test('baris baru di dalam tanda kutip dipertahankan', () => {
    const rows = parseCsv('question\n"baris satu\nbaris dua"')
    expect(rows).toHaveLength(2)
    expect(rows[1][0]).toBe('baris satu\nbaris dua')
  })

  test('kutip ganda yang di-escape', () => {
    expect(parseCsv('a\n"kata ""penting"""')[1][0]).toBe('kata "penting"')
  })

  test('CRLF diperlakukan sama seperti LF', () => {
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  test('BOM di awal file dibuang', () => {
    expect(parseCsv('\uFEFFid,nama')[0]).toEqual(['id', 'nama'])
  })

  test('baris kosong di akhir dibuang', () => {
    expect(parseCsv('a\n1\n\n\n')).toEqual([['a'], ['1']])
  })

  test('baris terakhir tanpa newline tetap terbaca', () => {
    expect(parseCsv('a\n1')).toEqual([['a'], ['1']])
  })

  test('delimiter bisa diganti (titik koma)', () => {
    expect(parseCsv('a;b\n1;2', ';')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  test('field kosong di tengah dipertahankan', () => {
    expect(parseCsv('a,b,c\n1,,3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '', '3'],
    ])
  })
})

describe('parseTable', () => {
  test('header dinormalisasi dan nomor baris mengikuti sumber', () => {
    const table = parseTable('Nama Soal,Tipe\nA,pilihan\nB,esai')
    expect(table.headers).toEqual(['nama_soal', 'tipe'])
    expect(table.rows.map((r) => r.line)).toEqual([2, 3])
  })

  test('file kosong menghasilkan tabel kosong', () => {
    expect(parseTable('')).toEqual({ headers: [], rows: [] })
  })
})

describe('cell', () => {
  const table = parseTable('nama,tipe\n  A  ,pilihan')

  test('mengambil nilai berdasarkan nama header dan memangkas spasi', () => {
    expect(cell(table, table.rows[0], 'nama')).toBe('A')
  })

  test('header tak dikenal menghasilkan string kosong, bukan error', () => {
    expect(cell(table, table.rows[0], 'tidak_ada')).toBe('')
  })

  test('baris pendek tidak melempar error', () => {
    const short = { line: 9, values: ['hanya-satu'] }
    expect(cell(table, short, 'tipe')).toBe('')
  })
})

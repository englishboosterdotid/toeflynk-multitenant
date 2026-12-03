/**
 * Minimal RFC 4180 CSV reader.
 *
 * Handles quoted fields, embedded commas, embedded newlines, escaped quotes
 * (""), CRLF or LF line endings, and a UTF-8 BOM — everything a spreadsheet
 * export realistically throws at us. No dependency needed.
 */

export interface CsvRow {
  /** 1-based line number in the source file, for error reporting. */
  line: number
  values: string[]
}

export interface CsvTable {
  headers: string[]
  rows: CsvRow[]
}

export function parseCsv(input: string, delimiter = ','): string[][] {
  const text = input.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let i = 0

  const pushField = () => {
    row.push(field)
    field = ''
  }
  const pushRow = () => {
    pushField()
    rows.push(row)
    row = []
  }

  while (i < text.length) {
    const ch = text[i]

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        inQuotes = false
        i++
        continue
      }
      field += ch
      i++
      continue
    }

    if (ch === '"' && field === '') {
      inQuotes = true
      i++
      continue
    }
    if (ch === delimiter) {
      pushField()
      i++
      continue
    }
    if (ch === '\r') {
      if (text[i + 1] === '\n') i++
      pushRow()
      i++
      continue
    }
    if (ch === '\n') {
      pushRow()
      i++
      continue
    }

    field += ch
    i++
  }

  // Trailing row without a newline terminator.
  if (field !== '' || row.length > 0) pushRow()

  // Drop fully-empty trailing rows (common in spreadsheet exports).
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''))
}

/** Parse into a header-keyed table. Header names are lowercased and trimmed. */
export function parseTable(input: string, delimiter = ','): CsvTable {
  const raw = parseCsv(input, delimiter)
  if (raw.length === 0) return { headers: [], rows: [] }

  const headers = raw[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'))
  const rows: CsvRow[] = raw.slice(1).map((values, index) => ({
    line: index + 2,
    values,
  }))

  return { headers, rows }
}

/** Row accessor that tolerates ragged rows and unknown headers. */
export function cell(table: CsvTable, row: CsvRow, key: string): string {
  const index = table.headers.indexOf(key)
  if (index === -1) return ''
  return (row.values[index] ?? '').trim()
}

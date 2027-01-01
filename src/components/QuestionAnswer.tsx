import { ArrowDown, ArrowUp } from 'lucide-react'
import { formatMatchingPair, parseClozeStem, parseMatchingPairs } from '../../shared/questions'
import type { Option } from '../../shared/types'

/**
 * Komponen jawaban bersama untuk tipe soal matching / cloze / ordering.
 * Dipakai oleh ExamRunner (ujian) dan PracticePage (latihan) agar perilaku
 * penyimpanan jawaban konsisten.
 */

export function MatchingInput({
  left,
  right,
  value,
  onChange,
  disabled = false,
}: {
  left: Option[]
  right: Option[]
  value: string[]
  onChange: (pairs: string[]) => void
  disabled?: boolean
}) {
  const map = parseMatchingPairs(value)
  const setPair = (leftKey: string, rightKey: string) => {
    const next = { ...map }
    if (rightKey) next[leftKey] = rightKey
    else delete next[leftKey]
    onChange(
      left
        .filter((option) => next[option.key])
        .map((option) => formatMatchingPair(option.key, next[option.key])),
    )
  }

  return (
    <div className="space-y-2.5">
      {left.map((option) => (
        <div
          key={option.key}
          className={`flex flex-col gap-2 rounded-xl border border-ink-200 px-4 py-3 text-sm sm:flex-row sm:items-center ${
            disabled ? 'opacity-90' : ''
          }`}
        >
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-ink-100 text-xs font-bold text-ink-600">
              {option.key}
            </span>
            <span className="leading-relaxed">{option.text}</span>
          </div>
          <select
            aria-label={`Pasangan untuk ${option.key}`}
            className="input w-full py-1.5 text-sm sm:w-56"
            disabled={disabled}
            value={map[option.key] ?? ''}
            onChange={(event) => setPair(option.key, event.target.value)}
          >
            <option value="">— pilih pasangan —</option>
            {right.map((choice) => (
              <option key={choice.key} value={choice.key}>
                {choice.key}. {choice.text}
              </option>
            ))}
          </select>
        </div>
      ))}
    </div>
  )
}

export function ClozeInput({
  stem,
  options,
  selected,
  blanks,
  onChange,
  disabled = false,
}: {
  stem: string
  options: Option[]
  selected: string[]
  blanks: string[]
  onChange: (patch: { selected?: string[]; blanks?: string[] }) => void
  disabled?: boolean
}) {
  const { segments, blanks: count } = parseClozeStem(stem)
  const bankMode = options.length > 0

  const setSelected = (index: number, key: string) => {
    const next = Array.from({ length: count }, (_, i) => selected[i] ?? '')
    next[index] = key
    onChange({ selected: next })
  }
  const setBlank = (index: number, text: string) => {
    const next = Array.from({ length: count }, (_, i) => blanks[i] ?? '')
    next[index] = text
    onChange({ blanks: next })
  }

  return (
    <div className="rounded-xl border border-ink-200 bg-ink-50/50 p-4">
      <p className="whitespace-pre-line text-sm leading-8 text-ink-800">
        {segments.map((segment, i) => {
          if (segment.kind === 'text') return <span key={i}>{segment.text}</span>
          const index = segment.index ?? 0
          if (bankMode) {
            return (
              <select
                key={i}
                aria-label={`Rumpang ${index + 1}`}
                className="input mx-1 inline-block w-auto min-w-28 px-2 py-1 align-baseline text-sm"
                disabled={disabled}
                value={selected[index] ?? ''}
                onChange={(event) => setSelected(index, event.target.value)}
              >
                <option value="">({index + 1})</option>
                {options.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.key}. {option.text}
                  </option>
                ))}
              </select>
            )
          }
          return (
            <input
              key={i}
              aria-label={`Rumpang ${index + 1}`}
              type="text"
              className="input mx-1 inline-block w-auto min-w-28 px-2 py-1 align-baseline text-sm"
              disabled={disabled}
              placeholder={`(${index + 1})`}
              value={blanks[index] ?? ''}
              onChange={(event) => setBlank(index, event.target.value)}
            />
          )
        })}
      </p>
      {bankMode ? (
        <p className="mt-2 text-[11px] text-ink-400">
          Pilih kata dari bank kata untuk setiap rumpang bernomor.
        </p>
      ) : null}
    </div>
  )
}

export function OrderingInput({
  options,
  value,
  onChange,
  disabled = false,
}: {
  options: Option[]
  value: string[]
  onChange: (keys: string[]) => void
  disabled?: boolean
}) {
  const optionMap = new Map(options.map((option) => [option.key, option.text]))
  const order = value.length === options.length && value.every((key) => optionMap.has(key))
    ? value
    : options.map((option) => option.key)

  const move = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= order.length) return
    const next = [...order]
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
  }

  return (
    <div className="space-y-2">
      <p className="text-[11px] text-ink-400">Gunakan tombol panah untuk menyusun urutan yang benar dari atas ke bawah.</p>
      {order.map((key, index) => (
        <div key={key} className="flex items-center gap-3 rounded-xl border border-ink-200 px-3 py-2.5 text-sm">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-50 text-xs font-bold text-brand-700">
            {index + 1}
          </span>
          <span className="flex-1 leading-relaxed">{optionMap.get(key) ?? key}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Naikkan"
              disabled={disabled || index === 0}
              onClick={() => move(index, -1)}
              className="rounded-md p-1.5 text-ink-500 hover:bg-ink-100 disabled:opacity-30"
            >
              <ArrowUp size={14} />
            </button>
            <button
              type="button"
              aria-label="Turunkan"
              disabled={disabled || index === order.length - 1}
              onClick={() => move(index, 1)}
              className="rounded-md p-1.5 text-ink-500 hover:bg-ink-100 disabled:opacity-30"
            >
              <ArrowDown size={14} />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}

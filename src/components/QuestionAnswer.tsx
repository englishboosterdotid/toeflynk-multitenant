import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import { useState } from 'react'
import { formatMatchingPair, parseClozeStem, parseMatchingPairs } from '../../shared/questions'
import type { Option } from '../../shared/types'
import { useI18n } from '../lib/i18n'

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
  const { t } = useI18n()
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
            aria-label={t('answer.pairFor', { key: option.key })}
            className="input w-full py-1.5 text-sm sm:w-56"
            disabled={disabled}
            value={map[option.key] ?? ''}
            onChange={(event) => setPair(option.key, event.target.value)}
          >
            <option value="">—</option>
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
  const { t } = useI18n()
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
                aria-label={t('answer.gap', { n: index + 1 })}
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
              aria-label={t('answer.gap', { n: index + 1 })}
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
      {bankMode ? <p className="mt-2 text-[11px] text-ink-400">{t('answer.clozeBankNote')}</p> : null}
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
  const { t } = useI18n()
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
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

  const moveTo = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return
    const next = [...order]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    onChange(next)
  }

  return (
    <div className="space-y-2">
      <p className="text-[11px] text-ink-400">{t('answer.orderingHint')}</p>
      {order.map((key, index) => (
        <div
          key={key}
          draggable={!disabled}
          onDragStart={(event) => {
            if (disabled) return
            setDragIndex(index)
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', key)
          }}
          onDragOver={(event) => {
            if (disabled || dragIndex === null) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            setOverIndex(index)
          }}
          onDrop={(event) => {
            if (disabled || dragIndex === null) return
            event.preventDefault()
            moveTo(dragIndex, index)
            setDragIndex(null)
            setOverIndex(null)
          }}
          onDragEnd={() => {
            setDragIndex(null)
            setOverIndex(null)
          }}
          className={`flex items-center gap-3 rounded-xl border bg-white px-3 py-2.5 text-sm transition ${
            overIndex === index && dragIndex !== null && dragIndex !== index ? 'border-brand-500 ring-2 ring-brand-100' : 'border-ink-200'
          } ${dragIndex === index ? 'opacity-60' : ''}`}
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-50 text-xs font-bold text-brand-700">
            {index + 1}
          </span>
          <span className="flex-1 leading-relaxed">{optionMap.get(key) ?? key}</span>
          <span
            className={`hidden shrink-0 text-ink-300 sm:block ${disabled ? '' : 'cursor-grab active:cursor-grabbing'}`}
            title={t('answer.dragHandle')}
            aria-hidden
          >
            <GripVertical size={15} />
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={t('answer.moveUp')}
              disabled={disabled || index === 0}
              onClick={() => move(index, -1)}
              className="rounded-md p-1.5 text-ink-500 hover:bg-ink-100 disabled:opacity-30"
            >
              <ArrowUp size={14} />
            </button>
            <button
              type="button"
              aria-label={t('answer.moveDown')}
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

import { create } from 'zustand'
import type { SiteDocument, SiteTheme } from '@shared/types'
import { BLOCK_LIBRARY, blockId, createBlock } from '@shared/blocks'

type Device = 'desktop' | 'tablet' | 'mobile'

interface BuilderState {
  doc: SiteDocument
  selectedId: string | null
  device: Device
  past: SiteDocument[]
  future: SiteDocument[]
  init: (doc: SiteDocument) => void
  select: (id: string | null) => void
  setDevice: (device: Device) => void
  addBlock: (type: string, index?: number) => void
  removeBlock: (id: string) => void
  duplicateBlock: (id: string) => void
  moveBlock: (from: number, to: number) => void
  updateProps: (id: string, patch: Record<string, any>) => void
  updateStyle: (id: string, patch: Record<string, any>) => void
  addColumnChild: (id: string, columnIndex: number, type: string) => void
  removeColumnChild: (id: string, columnIndex: number, childId: string) => void
  updateColumnChildProps: (id: string, childId: string, patch: Record<string, any>) => void
  setTheme: (patch: Partial<SiteTheme>) => void
  setSeo: (patch: Partial<SiteDocument['seo']>) => void
  undo: () => void
  redo: () => void
}

const MAX_HISTORY = 50

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

export const useBuilder = create<BuilderState>((set, get) => {
  const commit = (mutate: (draft: SiteDocument) => void) => {
    const state = get()
    const draft = clone(state.doc)
    mutate(draft)
    set({
      doc: draft,
      past: [...state.past.slice(-MAX_HISTORY + 1), state.doc],
      future: [],
    })
  }

  return {
    doc: { version: 1, theme: {} as SiteTheme, blocks: [], seo: { title: '', description: '' } },
    selectedId: null,
    device: 'desktop',
    past: [],
    future: [],

    init: (doc) => set({ doc, selectedId: null, past: [], future: [] }),
    select: (id) => set({ selectedId: id }),
    setDevice: (device) => set({ device }),

    addBlock: (type, index) => {
      if (!BLOCK_LIBRARY[type]) return
      const block = createBlock(type)
      commit((draft) => {
        if (index == null || index >= draft.blocks.length) draft.blocks.push(block)
        else draft.blocks.splice(index, 0, block)
      })
      set({ selectedId: block.id })
    },

    removeBlock: (id) =>
      commit((draft) => {
        draft.blocks = draft.blocks.filter((b) => b.id !== id)
      }),

    duplicateBlock: (id) => {
      const source = get().doc.blocks.find((b) => b.id === id)
      if (!source) return
      const copy = clone(source)
      copy.id = blockId()
      commit((draft) => {
        const index = draft.blocks.findIndex((b) => b.id === id)
        draft.blocks.splice(index + 1, 0, copy)
      })
      set({ selectedId: copy.id })
    },

    moveBlock: (from, to) =>
      commit((draft) => {
        if (to < 0 || to >= draft.blocks.length || from === to) return
        const [moved] = draft.blocks.splice(from, 1)
        draft.blocks.splice(to, 0, moved)
      }),

    updateProps: (id, patch) =>
      commit((draft) => {
        const block = draft.blocks.find((b) => b.id === id)
        if (block) block.props = { ...block.props, ...patch }
      }),

    updateStyle: (id, patch) =>
      commit((draft) => {
        const block = draft.blocks.find((b) => b.id === id)
        if (block) block.style = { ...(block.style ?? {}), ...patch }
      }),

    addColumnChild: (id, columnIndex, type) =>
      commit((draft) => {
        const block = draft.blocks.find((b) => b.id === id)
        if (!block) return
        block.columns = block.columns ?? [[], [], []]
        block.columns[columnIndex] = [...(block.columns[columnIndex] ?? []), createBlock(type)]
      }),

    removeColumnChild: (id, columnIndex, childId) =>
      commit((draft) => {
        const block = draft.blocks.find((b) => b.id === id)
        if (!block?.columns?.[columnIndex]) return
        block.columns[columnIndex] = block.columns[columnIndex].filter((c) => c.id !== childId)
      }),

    updateColumnChildProps: (id, childId, patch) =>
      commit((draft) => {
        const block = draft.blocks.find((b) => b.id === id)
        if (!block?.columns) return
        for (const column of block.columns) {
          const child = column.find((c) => c.id === childId)
          if (child) child.props = { ...child.props, ...patch }
        }
      }),

    setTheme: (patch) =>
      commit((draft) => {
        draft.theme = { ...draft.theme, ...patch }
      }),

    setSeo: (patch) =>
      commit((draft) => {
        draft.seo = { ...draft.seo, ...patch }
      }),

    undo: () => {
      const state = get()
      if (!state.past.length) return
      const previous = state.past[state.past.length - 1]
      set({
        doc: previous,
        past: state.past.slice(0, -1),
        future: [state.doc, ...state.future].slice(0, MAX_HISTORY),
      })
    },

    redo: () => {
      const state = get()
      if (!state.future.length) return
      const next = state.future[0]
      set({
        doc: next,
        future: state.future.slice(1),
        past: [...state.past, state.doc].slice(-MAX_HISTORY),
      })
    },
  }
})

import {
  closestCenter,
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Columns3,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  GripVertical,
  Image as ImageIcon,
  Laptop,
  Loader2,
  Monitor,
  Palette,
  Plus,
  Redo2,
  Settings2,
  Smartphone,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { SiteRenderer, type SiteContextValue } from '../../builder/blocks'
import { blockGroups, registry, styleFields } from '../../builder/registry'
import { useBuilder } from '../../builder/store'
import type { FieldDef } from '../../builder/types'
import { Alert, Badge, Button, Field, Input, Select, Textarea } from '../../components/ui'
import { api, uploadFile } from '../../lib/api'
import { useI18n } from '../../lib/i18n'
import { BLOCK_LIBRARY } from '@shared/blocks'
import type { BlockNode, SiteDocument } from '@shared/types'

/* ------------------------------ drag pieces ------------------------------ */

function LibraryItem({ type }: { type: string }) {
  const { lang } = useI18n()
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `lib:${type}`, data: { type } })
  const entry = BLOCK_LIBRARY[type]
  const meta = registry[type]

  return (
    <button
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`flex w-full items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 py-2.5 text-left text-xs font-semibold text-ink-700 transition hover:border-brand-300 hover:bg-brand-50 ${
        isDragging ? 'opacity-40' : ''
      }`}
    >
      <GripVertical size={13} className="text-ink-300" />
      <span className="flex-1 truncate">{lang === 'en' ? (meta?.label.en ?? entry.labelEn) : (meta?.label.id ?? entry.label)}</span>
      <Plus size={13} className="text-ink-300" />
    </button>
  )
}

function SortableBlock({
  block,
  index,
  total,
  selected,
  onSelect,
  onMove,
  onRemove,
  onDuplicate,
  doc,
  ctx,
}: {
  block: BlockNode
  index: number
  total: number
  selected: boolean
  onSelect: () => void
  onMove: (dir: -1 | 1) => void
  onRemove: () => void
  onDuplicate: () => void
  doc: SiteDocument
  ctx: SiteContextValue
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block.id })
  const style = { transform: CSS.Transform.toString(transform), transition }

  return (
    <div ref={setNodeRef} style={style} className={`group relative ${isDragging ? 'z-20 opacity-60' : ''}`}>
      <div
        className={`relative cursor-pointer transition ${selected ? 'ring-2 ring-brand-500 ring-offset-0' : 'hover:ring-2 hover:ring-brand-200'}`}
        onClick={(e) => {
          e.stopPropagation()
          onSelect()
        }}
      >
        <SiteRenderer doc={{ ...doc, blocks: [block] }} ctx={ctx} />

        <div
          className={`absolute right-3 top-3 z-10 flex items-center gap-1 rounded-xl bg-ink-900/85 px-1.5 py-1 text-white shadow-lg backdrop-blur transition ${
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <span {...attributes} {...listeners} className="cursor-grab rounded-md p-1 hover:bg-white/15" title="Geser">
            <GripVertical size={13} />
          </span>
          <button
            className="rounded-md p-1 hover:bg-white/15 disabled:opacity-30"
            onClick={(e) => {
              e.stopPropagation()
              onMove(-1)
            }}
            disabled={index === 0}
            title="Naik"
          >
            <ChevronUp size={13} />
          </button>
          <button
            className="rounded-md p-1 hover:bg-white/15 disabled:opacity-30"
            onClick={(e) => {
              e.stopPropagation()
              onMove(1)
            }}
            disabled={index === total - 1}
            title="Turun"
          >
            <ChevronDown size={13} />
          </button>
          <button
            className="rounded-md p-1 hover:bg-white/15"
            onClick={(e) => {
              e.stopPropagation()
              onDuplicate()
            }}
            title="Duplikat"
          >
            <Copy size={13} />
          </button>
          <button
            className="rounded-md p-1 hover:bg-rose-500"
            onClick={(e) => {
              e.stopPropagation()
              onRemove()
            }}
            title="Hapus"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    </div>
  )
}

function CanvasDropZone({ active }: { active: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'canvas-end' })
  return (
    <div
      ref={setNodeRef}
      className={`m-4 rounded-xl border-2 border-dashed px-4 py-6 text-center text-xs font-semibold transition ${
        isOver ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-400'
      }`}
    >
      {active ? 'Lepas di sini untuk menambah blok' : 'Tarik blok ke sini'}
    </div>
  )
}

/* ------------------------------ inspector ------------------------------ */

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={value || '#000000'}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-12 cursor-pointer rounded-lg border border-ink-200 bg-white p-1"
        />
        <Input value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="#1d4ed8" />
      </div>
    </Field>
  )
}

function ImageField({
  label,
  value,
  onChange,
  slug,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  slug: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const upload = async (file: File) => {
    setBusy(true)
    setError('')
    try {
      const res = await uploadFile(`/api/t/${slug}/admin/uploads`, file)
      onChange(res.url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Field label={label} hint={error || 'Unggah gambar atau tempel URL'}>
      <div className="flex items-center gap-2">
        <Input value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="https://…" />
        <Button variant="ghost" type="button" onClick={() => inputRef.current?.click()} disabled={busy}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
        </Button>
        {value ? (
          <Button variant="ghost" type="button" onClick={() => onChange('')}>
            <X size={15} />
          </Button>
        ) : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void upload(file)
          e.target.value = ''
        }}
      />
      {value ? <img src={value} alt="" className="mt-2 h-20 w-full rounded-lg border border-ink-200 object-cover" /> : null}
    </Field>
  )
}

function ListEditor({
  field,
  items,
  onChange,
  slug,
}: {
  field: FieldDef
  items: any[]
  onChange: (v: any[]) => void
  slug: string
}) {
  const list = Array.isArray(items) ? items : []
  const itemFields = field.itemFields ?? []

  const blank = () => Object.fromEntries(itemFields.map((f) => [f.key, f.type === 'number' ? 0 : '']))

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="label mb-0">{field.label}</span>
        <Button variant="ghost" type="button" onClick={() => onChange([...list, blank()])} className="px-2 py-1 text-xs">
          <Plus size={13} /> Tambah
        </Button>
      </div>

      {list.length === 0 ? <p className="text-xs text-ink-400">Belum ada item.</p> : null}

      {list.map((item, index) => (
        <div key={index} className="rounded-xl border border-ink-200 bg-ink-50/60 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-ink-400">#{index + 1}</span>
            <button
              type="button"
              className="rounded-md p-1 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
              onClick={() => onChange(list.filter((_, i) => i !== index))}
            >
              <Trash2 size={13} />
            </button>
          </div>
          <div className="space-y-2.5">
            {itemFields.map((sub) => (
              <FieldEditor
                key={sub.key}
                field={sub}
                slug={slug}
                value={item?.[sub.key]}
                onChange={(value) => onChange(list.map((row, i) => (i === index ? { ...row, [sub.key]: value } : row)))}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function FieldEditor({
  field,
  value,
  onChange,
  slug,
}: {
  field: FieldDef
  value: any
  onChange: (v: any) => void
  slug: string
}) {
  switch (field.type) {
    case 'text':
      return (
        <Field label={field.label}>
          <Input value={value ?? ''} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
        </Field>
      )
    case 'textarea':
      return (
        <Field label={field.label}>
          <Textarea value={value ?? ''} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
        </Field>
      )
    case 'number':
      return (
        <Field label={field.label}>
          <Input
            type="number"
            min={field.min}
            max={field.max}
            value={value ?? 0}
            onChange={(e) => onChange(Number(e.target.value))}
          />
        </Field>
      )
    case 'color':
      return <ColorField label={field.label} value={value ?? ''} onChange={onChange} />
    case 'select':
      return (
        <Field label={field.label}>
          <Select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
            {(field.options ?? []).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      )
    case 'image':
      return <ImageField label={field.label} value={value ?? ''} onChange={onChange} slug={slug} />
    case 'imageList':
      return (
        <Field label={field.label} hint="Satu URL per baris">
          <Textarea
            value={Array.isArray(value) ? value.join('\n') : ''}
            onChange={(e) => onChange(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))}
          />
        </Field>
      )
    case 'list':
      return <ListEditor field={field} items={value} onChange={onChange} slug={slug} />
    default:
      return null
  }
}

/* ------------------------------ page ------------------------------ */

type Panel = 'content' | 'style' | 'theme' | 'seo'

export default function Builder() {
  const { slug = '' } = useParams()
  const { t, lang } = useI18n()

  const {
    doc,
    selectedId,
    device,
    init,
    select,
    setDevice,
    addBlock,
    removeBlock,
    duplicateBlock,
    moveBlock,
    updateProps,
    updateStyle,
    addColumnChild,
    removeColumnChild,
    setTheme,
    setSeo,
    undo,
    redo,
    past,
    future,
  } = useBuilder()

  const [panel, setPanel] = useState<Panel>('content')
  const [preview, setPreview] = useState(false)
  const [dragging, setDragging] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [message, setMessage] = useState('')
  const initialised = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const site = useQuery({
    queryKey: ['builder-site', slug],
    queryFn: () =>
      api.get<{ draft: SiteDocument; published: SiteDocument | null; version: number; publishedAt: string | null }>(
        `/api/t/${slug}/admin/site`,
      ),
  })

  const tenant = useQuery({
    queryKey: ['public-tenant', slug],
    queryFn: () =>
      api.get<{
        tenant: { name: string; brand: any; locale: 'id' | 'en' }
        packages: { id: string; name: string; examType: string; priceIdr: number; durationDays: number; attemptLimit: number; features: string[] }[]
      }>(`/api/public/tenants/${slug}`),
  })

  useEffect(() => {
    if (site.data?.draft && !initialised.current) {
      init(site.data.draft)
      initialised.current = true
    }
  }, [site.data, init])

  const ctx: SiteContextValue = useMemo(
    () => ({
      slug,
      tenantName: tenant.data?.tenant.name ?? slug,
      packages: tenant.data?.packages ?? [],
      locale: (lang as 'id' | 'en') ?? 'id',
    }),
    [slug, tenant.data, lang],
  )

  /* autosave */
  useEffect(() => {
    if (!initialised.current) return
    if (timer.current) clearTimeout(timer.current)
    setSaveState('saving')
    timer.current = setTimeout(async () => {
      try {
        await api.put(`/api/t/${slug}/admin/site/draft`, { site: doc })
        setSaveState('saved')
      } catch {
        setSaveState('error')
      }
    }, 900)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [doc, slug])

  const publish = useMutation({
    mutationFn: () => api.post<{ version: number }>(`/api/t/${slug}/admin/site/publish`),
    onSuccess: (data) => {
      setMessage(`Situs dipublikasikan (versi ${data.version}).`)
      void site.refetch()
    },
    onError: (error) => setMessage(error instanceof Error ? error.message : 'Gagal mempublikasikan'),
  })

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))

  const onDragStart = (event: DragStartEvent) => setDragging(String(event.active.id))
  const onDragEnd = (event: DragEndEvent) => {
    setDragging(null)
    const { active, over } = event
    if (!over) return
    const activeId = String(active.id)

    if (activeId.startsWith('lib:')) {
      const type = activeId.slice(4)
      const overId = String(over.id)
      const index = doc.blocks.findIndex((b) => b.id === overId)
      addBlock(type, index === -1 ? undefined : index)
      return
    }

    if (activeId === String(over.id)) return
    const from = doc.blocks.findIndex((b) => b.id === activeId)
    const to = doc.blocks.findIndex((b) => b.id === String(over.id))
    if (from === -1 || to === -1) return
    moveBlock(from, to)
  }

  const selected = doc.blocks.find((b) => b.id === selectedId) ?? null
  const meta = selected ? registry[selected.type] : null

  const width = device === 'desktop' ? '100%' : device === 'tablet' ? '768px' : '390px'

  if (site.isLoading) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink-100">
        <Loader2 className="animate-spin text-ink-400" />
      </div>
    )
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-ink-100">
      {/* topbar */}
      <header className="flex flex-wrap items-center gap-2 border-b border-ink-200 bg-white px-3 py-2.5">
        <Link to={`/${slug}/admin`} className="rounded-lg p-2 text-ink-500 hover:bg-ink-100" title="Kembali">
          <X size={17} />
        </Link>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-ink-900">{t('nav.builder')}</p>
          <p className="truncate text-[11px] text-ink-400">/{slug}</p>
        </div>

        <div className="mx-2 hidden items-center gap-1 rounded-xl bg-ink-100 p-1 sm:flex">
          {(
            [
              { id: 'desktop', icon: Monitor },
              { id: 'tablet', icon: Laptop },
              { id: 'mobile', icon: Smartphone },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              onClick={() => setDevice(item.id)}
              title={t(`builder.${item.id}`)}
              className={`rounded-lg p-1.5 ${device === item.id ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500'}`}
            >
              <item.icon size={15} />
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={undo}
            disabled={!past.length}
            title={t('builder.undo')}
            className="rounded-lg p-2 text-ink-500 hover:bg-ink-100 disabled:opacity-30"
          >
            <Undo2 size={16} />
          </button>
          <button
            onClick={redo}
            disabled={!future.length}
            title={t('builder.redo')}
            className="rounded-lg p-2 text-ink-500 hover:bg-ink-100 disabled:opacity-30"
          >
            <Redo2 size={16} />
          </button>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <span className="hidden items-center gap-1.5 text-[11px] font-semibold text-ink-400 sm:flex">
            {saveState === 'saving' ? (
              <>
                <Loader2 size={12} className="animate-spin" /> {t('builder.saving')}
              </>
            ) : saveState === 'saved' ? (
              <>
                <Check size={12} className="text-emerald-600" /> {t('builder.saved')}
              </>
            ) : saveState === 'error' ? (
              <span className="text-rose-600">Gagal menyimpan</span>
            ) : null}
          </span>

          <button
            onClick={() => setPreview((v) => !v)}
            className={`btn text-xs ${preview ? 'bg-brand-600 text-white' : 'btn-ghost'}`}
          >
            <Eye size={14} /> {t('builder.preview')}
          </button>

          <a href={`/${slug}?preview=1`} target="_blank" rel="noreferrer" className="btn-ghost text-xs">
            <ExternalLink size={14} />
          </a>

          <Button onClick={() => publish.mutate()} disabled={publish.isPending} className="text-xs">
            {publish.isPending ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />}
            {t('builder.publish')}
          </Button>
        </div>
      </header>

      {message ? (
        <div className="border-b border-ink-200 bg-white px-3 py-2">
          <Alert tone="success">{message}</Alert>
        </div>
      ) : null}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd}>
        <div className="flex min-h-0 flex-1">
          {/* library */}
          {!preview ? (
            <aside className="hidden w-56 shrink-0 overflow-y-auto border-r border-ink-200 bg-white p-3 lg:block">
              <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wide text-ink-400">{t('builder.blocks')}</p>
              <div className="space-y-4">
                {blockGroups.map((group) => {
                  const types = Object.keys(BLOCK_LIBRARY).filter((type) => registry[type]?.group === group.id)
                  if (!types.length) return null
                  return (
                    <div key={group.id}>
                      <p className="mb-1.5 px-1 text-[11px] font-semibold text-ink-400">
                        {lang === 'en' ? group.label.en : group.label.id}
                      </p>
                      <div className="space-y-1.5">
                        {types.map((type) => (
                          <LibraryItem key={type} type={type} />
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </aside>
          ) : null}

          {/* canvas */}
          <div className="min-w-0 flex-1 overflow-y-auto p-4" onClick={() => select(null)}>
            <div className="mx-auto transition-all" style={{ width, maxWidth: '100%' }}>
              <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-sm">
                {doc.blocks.length === 0 ? (
                  <div className="p-16 text-center text-sm text-ink-400">{t('builder.emptyCanvas')}</div>
                ) : (
                  <SortableContext items={doc.blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                    {doc.blocks.map((block, index) => (
                      <SortableBlock
                        key={block.id}
                        block={block}
                        index={index}
                        total={doc.blocks.length}
                        selected={selectedId === block.id}
                        onSelect={() => {
                          select(block.id)
                          setPanel('content')
                        }}
                        onMove={(dir) => moveBlock(index, index + dir)}
                        onRemove={() => removeBlock(block.id)}
                        onDuplicate={() => duplicateBlock(block.id)}
                        doc={doc}
                        ctx={ctx}
                      />
                    ))}
                  </SortableContext>
                )}
                {!preview ? <CanvasDropZone active={Boolean(dragging)} /> : null}
              </div>
            </div>
          </div>

          {/* inspector */}
          {!preview ? (
            <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-ink-200 bg-white xl:block">
              <div className="flex items-center gap-1 border-b border-ink-100 p-2">
                {(
                  [
                    { id: 'content', label: 'Konten', icon: Settings2 },
                    { id: 'style', label: 'Gaya', icon: Palette },
                    { id: 'theme', label: t('builder.theme'), icon: Palette },
                    { id: 'seo', label: 'SEO', icon: Globe },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setPanel(tab.id)}
                    className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold ${
                      panel === tab.id ? 'bg-ink-900 text-white' : 'text-ink-500 hover:bg-ink-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="space-y-3.5 p-4">
                {panel === 'content' ? (
                  selected ? (
                    <>
                      <div className="flex items-center justify-between">
                        <Badge tone="blue">{meta?.label[lang === 'en' ? 'en' : 'id'] ?? selected.type}</Badge>
                        <button onClick={() => select(null)} className="rounded-md p-1 text-ink-400 hover:bg-ink-100">
                          <X size={14} />
                        </button>
                      </div>

                      {(meta?.fields ?? []).length === 0 && !meta?.supportsColumns ? (
                        <p className="text-xs text-ink-400">Blok ini tidak punya pengaturan konten.</p>
                      ) : null}

                      {(meta?.fields ?? []).map((field) => (
                        <FieldEditor
                          key={field.key}
                          field={field}
                          slug={slug}
                          value={selected.props?.[field.key]}
                          onChange={(value) => updateProps(selected.id, { [field.key]: value })}
                        />
                      ))}

                      {meta?.supportsColumns ? (
                        <div className="space-y-2 rounded-xl border border-ink-200 p-3">
                          <p className="flex items-center gap-1.5 text-xs font-bold text-ink-700">
                            <Columns3 size={13} /> {t('builder.columns')}
                          </p>
                          {(selected.columns ?? []).map((column, columnIndex) => (
                            <div key={columnIndex} className="rounded-lg bg-ink-50 p-2">
                              <div className="mb-1.5 flex items-center justify-between">
                                <span className="text-[11px] font-semibold text-ink-500">Kolom {columnIndex + 1}</span>
                                <Select
                                  className="w-28 py-1 text-[11px]"
                                  value=""
                                  onChange={(e) => {
                                    if (e.target.value) addColumnChild(selected.id, columnIndex, e.target.value)
                                    e.target.value = ''
                                  }}
                                >
                                  <option value="">+ blok</option>
                                  {Object.keys(BLOCK_LIBRARY)
                                    .filter((type) => type !== 'columns')
                                    .map((type) => (
                                      <option key={type} value={type}>
                                        {registry[type]?.label.id ?? type}
                                      </option>
                                    ))}
                                </Select>
                              </div>
                              {column.length === 0 ? (
                                <p className="text-[11px] text-ink-400">Kosong</p>
                              ) : (
                                <ul className="space-y-1">
                                  {column.map((child) => (
                                    <li key={child.id} className="flex items-center justify-between rounded-md bg-white px-2 py-1 text-[11px]">
                                      <span className="truncate">{registry[child.type]?.label.id ?? child.type}</span>
                                      <button
                                        onClick={() => removeColumnChild(selected.id, columnIndex, child.id)}
                                        className="text-ink-400 hover:text-rose-600"
                                      >
                                        <X size={11} />
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <p className="text-xs text-ink-400">{t('builder.selectBlock')}</p>
                  )
                ) : null}

                {panel === 'style' ? (
                  selected ? (
                    <>
                      {styleFields.map((field) => (
                        <FieldEditor
                          key={field.key}
                          field={field}
                          slug={slug}
                          value={(selected.style as Record<string, any> | undefined)?.[field.key]}
                          onChange={(value) => updateStyle(selected.id, { [field.key]: value })}
                        />
                      ))}
                    </>
                  ) : (
                    <p className="text-xs text-ink-400">{t('builder.selectBlock')}</p>
                  )
                ) : null}

                {panel === 'theme' ? (
                  <>
                    <ColorField label="Warna utama" value={doc.theme.primary} onChange={(v) => setTheme({ primary: v })} />
                    <ColorField label="Warna sekunder" value={doc.theme.secondary} onChange={(v) => setTheme({ secondary: v })} />
                    <ColorField label="Aksen" value={doc.theme.accent} onChange={(v) => setTheme({ accent: v })} />
                    <Field label="Font">
                      <Select value={doc.theme.font} onChange={(e) => setTheme({ font: e.target.value as any })}>
                        <option value="plus-jakarta">Plus Jakarta Sans</option>
                        <option value="inter">Inter</option>
                        <option value="manrope">Manrope</option>
                      </Select>
                    </Field>
                    <Field label="Sudut melengkung">
                      <Input
                        type="number"
                        min={0}
                        max={40}
                        value={doc.theme.radius}
                        onChange={(e) => setTheme({ radius: Number(e.target.value) })}
                      />
                    </Field>
                  </>
                ) : null}

                {panel === 'seo' ? (
                  <>
                    <Field label="Judul halaman">
                      <Input value={doc.seo.title} onChange={(e) => setSeo({ title: e.target.value })} />
                    </Field>
                    <Field label="Deskripsi" hint="Muncul di hasil pencarian dan pratinjau tautan.">
                      <Textarea value={doc.seo.description} onChange={(e) => setSeo({ description: e.target.value })} />
                    </Field>
                    <ImageField
                      label="Gambar OG"
                      slug={slug}
                      value={doc.seo.ogImage ?? ''}
                      onChange={(v) => setSeo({ ogImage: v })}
                    />
                  </>
                ) : null}
              </div>
            </aside>
          ) : null}
        </div>

        <DragOverlay>
          {dragging?.startsWith('lib:') ? (
            <div className="flex items-center gap-2 rounded-xl border border-brand-400 bg-white px-3 py-2.5 text-xs font-semibold text-brand-700 shadow-xl">
              <ImageIcon size={13} />
              {registry[dragging.slice(4)]?.label.id ?? dragging.slice(4)}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  )
}

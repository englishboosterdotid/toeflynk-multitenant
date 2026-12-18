import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, KeyRound, Plus, Webhook } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Spinner } from '../../components/ui'
import { api } from '../../lib/api'
import { ResellerLayout } from './ResellerLayout'

interface ApiKey {
  id: string
  name: string
  prefix: string
  scopesJson: string[]
  lastUsedAt: string | null
  revokedAt: string | null
}
interface Endpoint {
  id: string
  url: string
  eventsJson: string[]
  status: string
  deliveries: number
  failed: number
}
interface Delivery {
  id: string
  event: string
  success: boolean
  responseStatus: number | null
  attempts: number
  lastError: string | null
  createdAt: string
}

const SCOPES = ['orders:read', 'attempts:read', 'packages:read', 'students:read']
const EVENTS = ['order.paid', 'attempt.flagged', 'certificate.issued']

export default function ResellerIntegrations() {
  const { slug = '' } = useParams()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<'keys' | 'webhooks' | 'docs'>('keys')
  const [keyOpen, setKeyOpen] = useState(false)
  const [hookOpen, setHookOpen] = useState(false)
  const [keyForm, setKeyForm] = useState({ name: '', scopes: ['orders:read'] })
  const [hookForm, setHookForm] = useState({ url: '', events: ['order.paid'] })
  const [newToken, setNewToken] = useState('')
  const [error, setError] = useState('')

  const keys = useQuery({ queryKey: ['reseller-keys', slug], queryFn: () => api.get<{ keys: ApiKey[] }>(`/api/t/${slug}/admin/api-keys`) })
  const hooks = useQuery({ queryKey: ['reseller-hooks', slug], queryFn: () => api.get<{ endpoints: Endpoint[] }>(`/api/t/${slug}/admin/webhooks`) })
  const [selected, setSelected] = useState<string | null>(null)
  const deliveries = useQuery({
    queryKey: ['reseller-deliveries', slug, selected],
    queryFn: () => api.get<{ deliveries: Delivery[] }>(`/api/t/${slug}/admin/webhooks/${selected}/deliveries`),
    enabled: Boolean(selected),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['reseller-keys', slug] })
    queryClient.invalidateQueries({ queryKey: ['reseller-hooks', slug] })
    queryClient.invalidateQueries({ queryKey: ['reseller-deliveries', slug] })
  }

  const createKey = useMutation({
    mutationFn: () => api.post<{ token: string }>(`/api/t/${slug}/admin/api-keys`, keyForm),
    onSuccess: (data) => {
      setNewToken(data.token)
      setKeyForm({ name: '', scopes: ['orders:read'] })
      setError('')
      invalidate()
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal membuat API key'),
  })

  const createHook = useMutation({
    mutationFn: () => api.post(`/api/t/${slug}/admin/webhooks`, hookForm),
    onSuccess: () => {
      setHookOpen(false)
      setHookForm({ url: '', events: ['order.paid'] })
      setError('')
      invalidate()
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal menambah webhook'),
  })

  const revokeKey = useMutation({
    mutationFn: (id: string) => api.del(`/api/t/${slug}/admin/api-keys/${id}`),
    onSuccess: invalidate,
  })
  const removeHook = useMutation({
    mutationFn: (id: string) => api.del(`/api/t/${slug}/admin/webhooks/${id}`),
    onSuccess: invalidate,
  })
  const testHook = useMutation({
    mutationFn: (id: string) => api.post(`/api/t/${slug}/admin/webhooks/${id}/test`),
    onSuccess: invalidate,
  })

  const toggleScope = (scope: string) =>
    setKeyForm((prev) => ({
      ...prev,
      scopes: prev.scopes.includes(scope) ? prev.scopes.filter((s) => s !== scope) : [...prev.scopes, scope],
    }))
  const toggleEvent = (event: string) =>
    setHookForm((prev) => ({
      ...prev,
      events: prev.events.includes(event) ? prev.events.filter((e) => e !== event) : [...prev.events, event],
    }))

  return (
    <ResellerLayout slug={slug} title="Integrasi API" subtitle="API key, webhook, dan dokumentasi untuk sistem Anda.">
      <div className="flex gap-2">
        {(['keys', 'webhooks', 'docs'] as const).map((item) => (
          <button
            key={item}
            type="button"
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === item ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-600'}`}
            onClick={() => setTab(item)}
          >
            {item === 'keys' ? 'API key' : item === 'webhooks' ? 'Webhook' : 'Dokumentasi'}
          </button>
        ))}
      </div>

      {tab === 'keys' ? (
        <section className="mt-5">
          <div className="flex items-center justify-between">
            <p className="text-sm text-ink-500">Key hanya ditampilkan penuh saat dibuat.</p>
            <Button onClick={() => { setError(''); setNewToken(''); setKeyOpen(true) }}><Plus size={16} /> Buat key</Button>
          </div>
          {newToken ? (
            <Alert tone="success">
              <span className="font-mono text-xs break-all">{newToken}</span>
              <button className="ml-2 font-semibold underline" onClick={() => void navigator.clipboard.writeText(newToken)}>Salin</button>
            </Alert>
          ) : null}
          {keys.data?.keys.length ? (
            <div className="table-wrap mt-4">
              <table className="table">
                <thead><tr><th>Nama</th><th>Prefix</th><th>Scope</th><th>Terakhir dipakai</th><th /></tr></thead>
                <tbody>
                  {keys.data.keys.map((key) => (
                    <tr key={key.id}>
                      <td className="text-xs font-semibold">{key.name}</td>
                      <td className="font-mono text-[11px] text-ink-500">{key.prefix}…</td>
                      <td className="text-[11px]">{key.scopesJson.join(', ')}</td>
                      <td className="text-xs text-ink-500">{key.lastUsedAt ? new Date(key.lastUsedAt).toLocaleString('id-ID') : 'Belum pernah'}</td>
                      <td>
                        <Badge tone={key.revokedAt ? 'slate' : 'green'}>{key.revokedAt ? 'Dicabut' : 'Aktif'}</Badge>
                        {!key.revokedAt ? (
                          <Button variant="ghost" className="ml-2 px-2 py-1 text-xs" onClick={() => revokeKey.mutate(key.id)}>Cabut</Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="mt-4"><EmptyState title="Belum ada API key" description="Buat key untuk menghubungkan sistem Anda." /></div>}
        </section>
      ) : null}

      {tab === 'webhooks' ? (
        <section className="mt-5">
          <div className="flex items-center justify-between">
            <p className="text-sm text-ink-500">Kirim notifikasi ke URL Anda saat event terjadi.</p>
            <Button onClick={() => { setError(''); setHookOpen(true) }}><Plus size={16} /> Tambah endpoint</Button>
          </div>
          {hooks.data?.endpoints.length ? (
            <div className="mt-4 space-y-3">
              {hooks.data.endpoints.map((hook) => (
                <div key={hook.id} className="card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs font-semibold">{hook.url}</p>
                      <p className="mt-1 text-[11px] text-ink-400">{hook.eventsJson.join(', ')} · {hook.deliveries} kiriman · {hook.failed} gagal</p>
                    </div>
                    <div className="flex gap-2">
                      <Badge tone={hook.status === 'active' ? 'green' : 'slate'}>{hook.status}</Badge>
                      <Button variant="soft" className="px-2 py-1 text-xs" onClick={() => { setSelected(hook.id); testHook.mutate(hook.id) }}>Uji</Button>
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => removeHook.mutate(hook.id)}>Hapus</Button>
                    </div>
                  </div>
                  {selected === hook.id ? (
                    <div className="mt-3 border-t border-ink-100 pt-3">
                      {deliveries.data?.deliveries.length ? (
                        <ul className="space-y-1 text-[11px]">
                          {deliveries.data.deliveries.map((d) => (
                            <li key={d.id} className="flex gap-2">
                              <Badge tone={d.success ? 'green' : 'red'}>{d.success ? 'OK' : 'Gagal'}</Badge>
                              <span className="font-mono">{d.event}</span>
                              <span className="text-ink-400">HTTP {d.responseStatus ?? '—'} · {d.attempts}× · {new Date(d.createdAt).toLocaleString('id-ID')}</span>
                              {d.lastError ? <span className="text-rose-600">{d.lastError}</span> : null}
                            </li>
                          ))}
                        </ul>
                      ) : <p className="text-[11px] text-ink-400">Belum ada pengiriman.</p>}
                    </div>
                  ) : (
                    <button className="mt-2 text-[11px] font-semibold text-brand-600" onClick={() => setSelected(hook.id)}>Lihat pengiriman</button>
                  )}
                </div>
              ))}
            </div>
          ) : <div className="mt-4"><EmptyState title="Belum ada webhook" description="Tambahkan endpoint untuk menerima event." /></div>}
        </section>
      ) : null}

      {tab === 'docs' ? (
        <section className="card mt-5 space-y-4 p-5 text-sm text-ink-600">
          <div>
            <h3 className="text-sm font-bold text-ink-900">Base URL</h3>
            <code className="mt-1 block rounded bg-ink-50 p-2 text-xs">{window.location.origin}/api/integrations/v1</code>
          </div>
          <div>
            <h3 className="text-sm font-bold text-ink-900">Autentikasi</h3>
            <p className="mt-1 text-xs">Sertakan API key di header <code>X-API-Key</code>. Semua data otomatis dibatasi ke tenant Anda.</p>
            <pre className="mt-2 overflow-x-auto rounded bg-ink-900 p-3 text-[11px] text-ink-100">{`curl -H "X-API-Key: tk_..." \\\n  ${window.location.origin}/api/integrations/v1/orders`}</pre>
          </div>
          <div>
            <h3 className="text-sm font-bold text-ink-900">Endpoint</h3>
            <ul className="mt-1 space-y-1 text-xs">
              <li><code>GET /orders</code> — pesanan terbaru (scope orders:read)</li>
              <li><code>GET /attempts</code> — sesi ujian (scope attempts:read)</li>
              <li><code>GET /packages</code> — paket tenant (scope packages:read)</li>
              <li><code>GET /students</code> — daftar siswa (scope students:read)</li>
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-bold text-ink-900">Webhook</h3>
            <p className="mt-1 text-xs">Event: {EVENTS.join(', ')}. Header <code>X-Toeflynk-Signature</code> berisi HMAC-SHA256 dari <code>timestamp.body</code> dengan secret endpoint.</p>
          </div>
          <div className="border-t border-ink-100 pt-3">
            <a href="/docs/api" target="_blank" rel="noreferrer" className="text-xs font-semibold text-brand-600 hover:underline">
              Buka dokumentasi API &amp; webhook lengkap (contoh kode, signature, rate limit) ↗
            </a>
          </div>
        </section>
      ) : null}

      <Modal
        open={keyOpen}
        onClose={() => setKeyOpen(false)}
        title="Buat API key"
        footer={<><Button variant="ghost" onClick={() => setKeyOpen(false)}>Batal</Button><Button disabled={createKey.isPending || !keyForm.name.trim()} onClick={() => createKey.mutate()}>Buat</Button></>}
      >
        <div className="space-y-3">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field label="Nama"><Input value={keyForm.name} onChange={(e) => setKeyForm((p) => ({ ...p, name: e.target.value }))} placeholder="Sistem internal" /></Field>
          <Field label="Scope">
            <div className="space-y-1">
              {SCOPES.map((scope) => (
                <label key={scope} className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={keyForm.scopes.includes(scope)} onChange={() => toggleScope(scope)} /> {scope}
                </label>
              ))}
            </div>
          </Field>
        </div>
      </Modal>

      <Modal
        open={hookOpen}
        onClose={() => setHookOpen(false)}
        title="Tambah webhook"
        footer={<><Button variant="ghost" onClick={() => setHookOpen(false)}>Batal</Button><Button disabled={createHook.isPending || !hookForm.url.trim()} onClick={() => createHook.mutate()}>Simpan</Button></>}
      >
        <div className="space-y-3">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field label="URL endpoint"><Input value={hookForm.url} onChange={(e) => setHookForm((p) => ({ ...p, url: e.target.value }))} placeholder="https://example.com/webhook" /></Field>
          <Field label="Event">
            <div className="space-y-1">
              {EVENTS.map((event) => (
                <label key={event} className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={hookForm.events.includes(event)} onChange={() => toggleEvent(event)} /> {event}
                </label>
              ))}
            </div>
          </Field>
        </div>
      </Modal>
    </ResellerLayout>
  )
}

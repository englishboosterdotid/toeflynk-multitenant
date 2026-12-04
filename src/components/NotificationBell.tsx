import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { dateTime } from '../lib/format'

interface Notification {
  id: string
  type: string
  title: string
  body: string
  href: string | null
  readAt: string | null
  createdAt: string
}

interface NotificationResponse {
  notifications: Notification[]
  unread: number
}

export function NotificationBell({
  slug,
  scope,
}: {
  slug: string
  scope: 'admin' | 'student'
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const key = ['notifications', slug, scope]
  const base = `/api/t/${slug}/${scope}/notifications`
  const fallbackHref = scope === 'admin' ? `/${slug}/admin/dukungan` : `/${slug}/app/bantuan`

  const notes = useQuery({
    queryKey: key,
    queryFn: () => api.get<NotificationResponse>(base),
    enabled: Boolean(slug),
    refetchInterval: 30_000,
  })

  const read = useMutation({
    mutationFn: (id: string) => api.post(`${base}/${id}/read`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  })

  const readAll = useMutation({
    mutationFn: () => api.post(`${base}/read-all`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  })

  const unread = notes.data?.unread ?? 0

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={unread ? `Notifikasi, ${unread} belum dibaca` : 'Notifikasi'}
        onClick={() => setOpen((value) => !value)}
        className="relative rounded-lg p-2 text-ink-500 transition hover:bg-ink-100 hover:text-ink-900"
      >
        <Bell size={17} />
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-bold leading-none text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <>
          <button
            type="button"
            aria-label="Tutup notifikasi"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-ink-200 bg-white shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-ink-100 px-4 py-3">
              <p className="text-xs font-bold text-ink-900">Notifikasi</p>
              {unread > 0 ? (
                <button
                  type="button"
                  disabled={readAll.isPending}
                  onClick={() => readAll.mutate()}
                  className="text-[11px] font-semibold text-brand-600 hover:underline disabled:opacity-50"
                >
                  {readAll.isPending ? 'Menandai…' : 'Tandai semua dibaca'}
                </button>
              ) : null}
            </div>

            <div className="max-h-96 overflow-y-auto">
              {notes.data?.notifications.length ? (
                notes.data.notifications.map((note) => (
                  <Link
                    key={note.id}
                    to={note.href || fallbackHref}
                    onClick={() => {
                      if (!note.readAt) read.mutate(note.id)
                      setOpen(false)
                    }}
                    className={`block border-b border-ink-100 px-4 py-3 transition last:border-b-0 hover:bg-ink-50 ${
                      note.readAt ? 'bg-white' : 'bg-brand-50/60'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {!note.readAt ? <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" /> : null}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ink-900">{note.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-ink-600">{note.body}</p>
                        <p className="mt-1 text-[10px] text-ink-400">{dateTime(note.createdAt)}</p>
                      </div>
                    </div>
                  </Link>
                ))
              ) : (
                <p className="px-4 py-8 text-center text-xs text-ink-400">Belum ada notifikasi.</p>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}

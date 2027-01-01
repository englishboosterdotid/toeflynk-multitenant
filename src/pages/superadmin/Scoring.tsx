import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Save, Target } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Input, Select, Spinner } from '../../components/ui'
import { api } from '../../lib/api'
import { useI18n } from '../../lib/i18n'
import { SuperLayout } from './SuperLayout'

interface Band {
  id: string
  profileId: string
  partKey: string
  level: string
  rawMin: number
  rawMax: number
  outMin: number
  outMax: number
  mode: 'linear' | 'lookup' | 'percentage'
}

interface Profile {
  id: string
  examType: string
  name: string
  version: number
  isActive: boolean
  bands: Band[]
}

const examLabel: Record<string, string> = {
  toefl_itp: 'TOEFL ITP',
  toeic_lr: 'TOEIC L&R',
  ielts_academic: 'IELTS Academic',
  marlins: 'Marlins (Seafarers)',
}

export default function SuperScoring() {
  const { t } = useI18n()
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['super-scoring'],
    queryFn: () => api.get<{ profiles: Profile[] }>('/api/admin/scoring-profiles'),
  })

  const patch = useMutation({
    mutationFn: (payload: { id: string; body: Record<string, unknown> }) =>
      api.patch(`/api/admin/score-bands/${payload.id}`, payload.body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['super-scoring'] }),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  const profiles = data?.profiles ?? []

  return (
    <SuperLayout title={t('nav.scoring')} subtitle={t('super.scoringSubtitle')}>
      <div className="space-y-5">
        {profiles.map((profile) => (
          <div key={profile.id} className="card p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-5 py-4">
              <div>
                <p className="flex items-center gap-2 text-sm font-bold text-ink-900">
                  <Target size={15} className="text-brand-600" />
                  {profile.name}
                  <Badge tone={profile.isActive ? 'green' : 'slate'}>{profile.isActive ? t('common.active') : t('common.inactive')}</Badge>
                </p>
                <p className="mt-0.5 text-[11px] text-ink-400">
                  {examLabel[profile.examType] ?? profile.examType} · v{profile.version} · {t('super.bandsCount', { n: profile.bands.length })}
                </p>
              </div>
            </div>

            {profile.bands.length === 0 ? (
              <p className="px-5 py-6 text-center text-xs text-ink-400">{t('super.noBands')}</p>
            ) : (
              <div className="table-wrap border-0">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('super.sectionCol')}</th>
                      <th>{t('super.levelCol')}</th>
                      <th>{t('super.correctRange')}</th>
                      <th>{t('super.scoreRange')}</th>
                      <th>{t('super.modeCol')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {profile.bands.map((band) => (
                      <BandRow key={band.id} band={band} onSave={(body) => patch.mutate({ id: band.id, body })} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}

        {profiles.length === 0 ? <p className="text-center text-sm text-ink-400">{t('super.noProfiles')}</p> : null}
      </div>
    </SuperLayout>
  )
}

function BandRow({ band, onSave }: { band: Band; onSave: (body: Record<string, unknown>) => void }) {
  const { t } = useI18n()
  const [form, setForm] = useState({
    rawMin: band.rawMin,
    rawMax: band.rawMax,
    outMin: band.outMin,
    outMax: band.outMax,
    mode: band.mode,
  })
  const [dirty, setDirty] = useState(false)

  const update = (patch: Partial<typeof form>) => {
    setForm((prev) => ({ ...prev, ...patch }))
    setDirty(true)
  }

  return (
    <tr>
      <td className="font-mono text-xs font-semibold">{band.partKey}</td>
      <td>
        <Badge tone={band.level === 'part' ? 'purple' : 'blue'}>{band.level}</Badge>
      </td>
      <td>
        <div className="flex items-center gap-1.5">
          <Input
            type="number"
            value={form.rawMin}
            onChange={(e) => update({ rawMin: Number(e.target.value) })}
            className="w-16 px-2 py-1 text-xs"
          />
          <span className="text-ink-300">–</span>
          <Input
            type="number"
            value={form.rawMax}
            onChange={(e) => update({ rawMax: Number(e.target.value) })}
            className="w-16 px-2 py-1 text-xs"
          />
        </div>
      </td>
      <td>
        <div className="flex items-center gap-1.5">
          <Input
            type="number"
            value={form.outMin}
            onChange={(e) => update({ outMin: Number(e.target.value) })}
            className="w-16 px-2 py-1 text-xs"
          />
          <span className="text-ink-300">–</span>
          <Input
            type="number"
            value={form.outMax}
            onChange={(e) => update({ outMax: Number(e.target.value) })}
            className="w-16 px-2 py-1 text-xs"
          />
        </div>
      </td>
      <td>
        <Select value={form.mode} onChange={(e) => update({ mode: e.target.value as Band['mode'] })} className="w-24 px-2 py-1 text-xs">
          <option value="linear">linear</option>
          <option value="lookup">lookup</option>
          <option value="percentage">percentage</option>
        </Select>
      </td>
      <td className="text-right">
        <Button
          variant={dirty ? 'primary' : 'ghost'}
          className="px-2.5 py-1 text-[11px]"
          disabled={!dirty}
          onClick={() => {
            onSave(form)
            setDirty(false)
          }}
        >
          <Save size={12} /> {dirty ? t('common.save') : t('super.savedLabel')}
        </Button>
      </td>
    </tr>
  )
}

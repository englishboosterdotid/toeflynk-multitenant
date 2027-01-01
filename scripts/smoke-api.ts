/**
 * Smoke test API end-to-end untuk CI / setelah deploy.
 * Hanya memakai HTTP (tanpa akses database) dan mengandalkan data demo hasil `db:seed`.
 *
 * Pemakaian: bun run smoke:api
 * Env opsional: SMOKE_BASE_URL (default http://127.0.0.1:3000), SMOKE_TENANT (default lpkcerdas)
 */
const BASE = (process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '')
const SLUG = process.env.SMOKE_TENANT ?? 'lpkcerdas'
const PASSWORD = 'Demo1234!'

const failures: string[] = []
const check = (name: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
  if (!ok) failures.push(name)
}

async function login(email: string, tenantSlug?: string) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, ...(tenantSlug ? { tenantSlug } : {}) }),
  })
  const cookie = (res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie') ?? ''])
    .map((value) => value.split(';')[0])
    .filter(Boolean)
    .join('; ')
  const data = (await res.json().catch(() => null)) as any
  return { status: res.status, ok: res.ok, cookie, data }
}

async function call(method: string, path: string, cookie = '', body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const data = (await res.json().catch(() => null)) as any
  return { status: res.status, ok: res.ok, data }
}

/* 1. Health */
const health = await call('GET', '/api/health')
check('GET /api/health sehat & database up', health.status === 200 && health.data?.ok === true && health.data?.db === 'up', health.data)

/* 2. Superadmin: bank & tipe soal baru */
const admin = await login('super@toeflynk.id')
check('login superadmin', admin.ok && Boolean(admin.cookie), admin.status)

const families = await call('GET', '/api/admin/families', admin.cookie)
const grammar = (families.data?.families ?? []).find((f: any) => f.code === 'marlins.grammar')
const listening = (families.data?.families ?? []).find((f: any) => f.code === 'marlins.listening')
check('family Marlins grammar & listening tersedia', Boolean(grammar) && Boolean(listening))

for (const type of ['matching', 'cloze', 'ordering']) {
  const res = await call('GET', `/api/admin/bank?familyId=${grammar?.id ?? ''}&type=${type}&limit=5`, admin.cookie)
  check(`bank Marlins punya soal ${type}`, res.ok && (res.data?.total ?? 0) >= 1, { total: res.data?.total })
}

const search = await call('GET', `/api/admin/bank?familyId=${grammar?.id ?? ''}&q=${encodeURIComponent('match each')}&limit=10`, admin.cookie)
check(
  'pencarian bank soal berfungsi',
  search.ok && (search.data?.total ?? 0) >= 1 && (search.data?.questions ?? []).every((q: any) => q.stem.toLowerCase().includes('match each')),
  { total: search.data?.total },
)

const profiles = await call('GET', '/api/admin/scoring-profiles', admin.cookie)
const marlinsProfile = (profiles.data?.profiles ?? []).find((p: any) => p.examType === 'marlins')
check('profil skor Marlins punya ambang level', Boolean(marlinsProfile) && (marlinsProfile.configJson?.levels?.length ?? 0) >= 5, marlinsProfile?.configJson)

/* 3. Owner: domain kustom endpoint */
const owner = await login('owner@lpkcerdas.id', SLUG)
check('login owner tenant', owner.ok && Boolean(owner.cookie), owner.status)
const domain = await call('GET', `/api/t/${SLUG}/admin/domain`, owner.cookie)
check(
  'endpoint domain kustom merespons',
  domain.ok && ['none', 'pending', 'active'].includes(domain.data?.domain?.status),
  domain.data,
)

/* 4. Siswa: latihan Marlins listening & metadata audio */
const student = await login('siswa1@lpkcerdas.id', SLUG)
check('login siswa demo', student.ok && Boolean(student.cookie), student.status)
const sets = await call('GET', `/api/t/${SLUG}/student/practice/sets`, student.cookie)
const listeningSet = (sets.data?.sets ?? []).find((s: any) => s.examType === 'marlins' && s.skill === 'listening')
check('set latihan Marlins Listening tersedia', sets.ok && Boolean(listeningSet) && listeningSet.questionCount >= 10, listeningSet)

if (listeningSet) {
  const questions = await call('GET', `/api/t/${SLUG}/student/practice/questions?familyId=${encodeURIComponent(listeningSet.id)}&limit=5`, student.cookie)
  const items = (questions.data?.questions ?? []) as any[]
  check(
    'soal listening membawa transcript & prompt audio',
    questions.ok && items.length >= 1 && items.every((q) => typeof q.extra?.transcript === 'string' && q.extra.transcript.length > 0 && typeof q.extra?.prompt === 'string' && 'audioUrl' in q),
    items[0],
  )
  const first = items[0]
  if (first) {
    const answered = await call('POST', `/api/t/${SLUG}/student/practice/answer`, student.cookie, {
      questionId: first.id,
      selected: [first.options?.[0]?.key ?? 'A'],
    })
    check('jawaban latihan dapat diperiksa', answered.ok && typeof answered.data?.correct === 'boolean', answered.data)
  }
}

console.log(failures.length ? `\n${failures.length} FAILED: ${failures.join(', ')}` : '\nALL PASS')
process.exit(failures.length ? 1 : 0)

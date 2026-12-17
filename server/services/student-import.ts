/**
 * Impor peserta massal dari CSV.
 *
 * Satu baris = satu peserta. Kolom `paket` opsional; bila diisi, peserta
 * langsung mendapat entitlement (sumber `import`). Validasi bersifat
 * all-or-nothing: satu baris salah berarti tidak ada yang ditulis, dan laporan
 * menyebut nomor barisnya. `dryRun: true` hanya memvalidasi.
 */
import { and, eq, inArray } from 'drizzle-orm'
import { config } from '../config'
import { db } from '../db/client'
import { packages, passwordResets, studentProfiles, tenants, users } from '../db/schema'
import { cell, parseTable, type CsvRow, type CsvTable } from '../lib/csv'
import { sha256 } from '../lib/crypto'
import { newId, newToken } from '../lib/ids'
import { hashPassword } from '../lib/password'
import { queueMail, setPasswordMail } from './mail'
import {
  findOrCreateStudent,
  grantEntitlement,
  normalizeStudentEmail,
  type GrantablePackage,
} from './student-access'

export const IMPORT_MAX_ROWS = 500
export const IMPORT_HEADERS = [
  'nama',
  'email',
  'telepon',
  'paket',
  'durasi_hari',
  'kuota_percobaan',
  'tag',
  'sumber',
  'catatan',
]

const ALIASES = {
  name: ['nama', 'name', 'nama_lengkap', 'nama_peserta'],
  email: ['email', 'e_mail', 'surel'],
  phone: ['telepon', 'phone', 'whatsapp', 'wa', 'no_wa', 'hp', 'no_hp'],
  package: ['paket', 'package', 'package_id', 'paket_id', 'nama_paket'],
  duration: ['durasi_hari', 'duration_days', 'masa_berlaku', 'hari'],
  attempt: ['kuota_percobaan', 'attempt_limit', 'percobaan', 'kuota'],
  tags: ['tag', 'tags'],
  source: ['sumber', 'source'],
  note: ['catatan', 'note'],
} as const

export interface ImportPackageOption {
  id: string
  name: string
}

export interface ParsedImportRow {
  line: number
  name: string
  email: string
  phone: string | null
  packageId: string | null
  packageName: string | null
  durationDays: number | null
  attemptLimit: number | null
  tags: string[]
  source: string | null
  note: string | null
}

export interface ImportIssue {
  line: number
  message: string
}

function pick(table: CsvTable, row: CsvRow, aliases: readonly string[]) {
  for (const alias of aliases) {
    if (table.headers.includes(alias)) {
      const value = cell(table, row, alias)
      if (value) return value
    }
  }
  return ''
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/**
 * Parse + validasi struktur CSV tanpa menyentuh database. Mengembalikan baris
 * yang valid dan daftar masalah (nomor baris + pesan).
 */
export function parseStudentImport(
  csv: string,
  packageOptions: ImportPackageOption[],
): { rows: ParsedImportRow[]; issues: ImportIssue[]; total: number } {
  const table = parseTable(csv)
  const issues: ImportIssue[] = []

  if (table.headers.length === 0) {
    return { rows: [], issues: [{ line: 1, message: 'File kosong atau tidak bisa dibaca.' }], total: 0 }
  }

  const hasName = ALIASES.name.some((alias) => table.headers.includes(alias))
  const hasEmail = ALIASES.email.some((alias) => table.headers.includes(alias))
  if (!hasName) issues.push({ line: 1, message: 'Kolom "nama" tidak ditemukan di header.' })
  if (!hasEmail) issues.push({ line: 1, message: 'Kolom "email" tidak ditemukan di header.' })
  if (issues.length) return { rows: [], issues, total: table.rows.length }

  if (table.rows.length === 0) {
    return { rows: [], issues: [{ line: 1, message: 'Tidak ada baris data di file.' }], total: 0 }
  }
  if (table.rows.length > IMPORT_MAX_ROWS) {
    return {
      rows: [],
      issues: [{ line: 1, message: `Maksimal ${IMPORT_MAX_ROWS} baris per impor (file berisi ${table.rows.length}).` }],
      total: table.rows.length,
    }
  }

  const byId = new Map(packageOptions.map((pkg) => [pkg.id.toLowerCase(), pkg]))
  const byName = new Map(packageOptions.map((pkg) => [pkg.name.trim().toLowerCase(), pkg]))
  const seenEmails = new Map<string, number>()
  const rows: ParsedImportRow[] = []

  for (const row of table.rows) {
    const lineIssues: string[] = []
    const name = pick(table, row, ALIASES.name)
    const rawEmail = pick(table, row, ALIASES.email)
    const email = normalizeStudentEmail(rawEmail)
    const phone = pick(table, row, ALIASES.phone)
    const rawPackage = pick(table, row, ALIASES.package)
    const rawDuration = pick(table, row, ALIASES.duration)
    const rawAttempt = pick(table, row, ALIASES.attempt)
    const rawTags = pick(table, row, ALIASES.tags)
    const source = pick(table, row, ALIASES.source)
    const note = pick(table, row, ALIASES.note)

    if (name.length < 2) lineIssues.push('Nama wajib diisi (minimal 2 karakter).')
    if (!EMAIL_RE.test(email) || email.length > 160) lineIssues.push('Email tidak valid.')
    else if (seenEmails.has(email)) lineIssues.push(`Email duplikat di file (sudah ada di baris ${seenEmails.get(email)}).`)
    else seenEmails.set(email, row.line)

    if (phone.length > 30) lineIssues.push('Nomor telepon maksimal 30 karakter.')

    let pkg: ImportPackageOption | undefined
    if (rawPackage) {
      pkg = byId.get(rawPackage.toLowerCase()) ?? byName.get(rawPackage.trim().toLowerCase())
      if (!pkg) lineIssues.push(`Paket "${rawPackage}" tidak ditemukan.`)
    }

    let durationDays: number | null = null
    if (rawDuration) {
      const value = Number(rawDuration)
      if (!Number.isInteger(value) || value < 1 || value > 3650) lineIssues.push('Durasi hari harus bilangan bulat 1–3650.')
      else durationDays = value
    }

    let attemptLimit: number | null = null
    if (rawAttempt) {
      const value = Number(rawAttempt)
      if (!Number.isInteger(value) || value < 1 || value > 100) lineIssues.push('Kuota percobaan harus bilangan bulat 1–100.')
      else attemptLimit = value
    }

    if ((durationDays || attemptLimit) && !rawPackage) {
      lineIssues.push('Durasi/kuota hanya berlaku bila kolom paket diisi.')
    }

    const tags = rawTags
      .split(/[;|]/)
      .map((tag) => tag.trim().slice(0, 24))
      .filter(Boolean)
      .slice(0, 12)

    if (lineIssues.length) {
      for (const message of lineIssues) issues.push({ line: row.line, message })
      continue
    }

    rows.push({
      line: row.line,
      name: name.trim(),
      email,
      phone: phone || null,
      packageId: pkg?.id ?? null,
      packageName: pkg?.name ?? null,
      durationDays,
      attemptLimit,
      tags,
      source: source || null,
      note: note || null,
    })
  }

  return { rows, issues, total: table.rows.length }
}

export interface ImportPreviewRow {
  line: number
  name: string
  email: string
  packageName: string | null
  durationDays: number | null
  attemptLimit: number | null
  existing: boolean
}

export interface ImportResult {
  ok: boolean
  dryRun: boolean
  total: number
  valid: number
  created: number
  existing: number
  grants: number
  errors: ImportIssue[]
  preview: ImportPreviewRow[]
}

async function loadTenantPackages(tenantId: string): Promise<GrantablePackage[]> {
  return db
    .select({
      id: packages.id,
      name: packages.name,
      examId: packages.examId,
      examType: packages.examType,
      durationDays: packages.durationDays,
      attemptLimit: packages.attemptLimit,
    })
    .from(packages)
    .where(eq(packages.tenantId, tenantId))
}

export async function importStudentsCsv(params: {
  tenantId: string
  csv: string
  dryRun?: boolean
  actorId?: string | null
}): Promise<ImportResult> {
  const pkgList = await loadTenantPackages(params.tenantId)
  const pkgMap = new Map(pkgList.map((pkg) => [pkg.id, pkg]))
  const parsed = parseStudentImport(
    params.csv,
    pkgList.map((pkg) => ({ id: pkg.id, name: pkg.name })),
  )
  const empty: ImportResult = {
    ok: false,
    dryRun: Boolean(params.dryRun),
    total: parsed.total,
    valid: 0,
    created: 0,
    existing: 0,
    grants: 0,
    errors: parsed.issues,
    preview: [],
  }
  if (parsed.issues.length) return empty

  const emails = parsed.rows.map((row) => row.email)
  const existingUsers = emails.length
    ? await db
        .select({ id: users.id, email: users.email, status: users.status })
        .from(users)
        .where(inArray(users.email, emails))
    : []
  const existingMap = new Map(existingUsers.map((user) => [user.email, user]))

  const errors: ImportIssue[] = []
  for (const row of parsed.rows) {
    const existing = existingMap.get(row.email)
    if (existing && existing.status !== 'active') {
      errors.push({ line: row.line, message: 'Akun dengan email ini tidak aktif.' })
    }
  }
  if (errors.length) return { ...empty, errors }

  const preview: ImportPreviewRow[] = parsed.rows.map((row) => ({
    line: row.line,
    name: row.name,
    email: row.email,
    packageName: row.packageName,
    durationDays: row.durationDays,
    attemptLimit: row.attemptLimit,
    existing: existingMap.has(row.email),
  }))

  if (params.dryRun) {
    return {
      ok: true,
      dryRun: true,
      total: parsed.total,
      valid: parsed.rows.length,
      created: 0,
      existing: preview.filter((row) => row.existing).length,
      grants: parsed.rows.filter((row) => row.packageId).length,
      errors: [],
      preview,
    }
  }

  const [tenant] = await db
    .select({ slug: tenants.slug, name: tenants.name, brand: tenants.brandJson, locale: tenants.defaultLocale })
    .from(tenants)
    .where(eq(tenants.id, params.tenantId))
    .limit(1)

  // Satu hash placeholder untuk seluruh akun baru di batch ini — kata sandinya
  // acak dan tidak pernah dikirim, akses pertama tetap lewat tautan email.
  const placeholderHash = await hashPassword(newToken())
  const invites: { userId: string; name: string; email: string; packageName: string | null }[] = []
  let created = 0
  let existing = 0
  let grants = 0

  await db.transaction(async (tx) => {
    for (const row of parsed.rows) {
      const result = await findOrCreateStudent(
        {
          tenantId: params.tenantId,
          name: row.name,
          email: row.email,
          phone: row.phone,
          locale: tenant?.locale,
          passwordHash: placeholderHash,
        },
        tx,
      )
      if (result.created) {
        created++
        invites.push({ userId: result.userId, name: row.name, email: row.email, packageName: row.packageName })
      } else {
        existing++
      }

      if (row.packageId) {
        const pkg = pkgMap.get(row.packageId)!
        await grantEntitlement(
          {
            tenantId: params.tenantId,
            userId: result.userId,
            pkg,
            durationDays: row.durationDays,
            attemptLimit: row.attemptLimit,
            source: 'import',
            actorId: params.actorId ?? null,
            note: `impor CSV baris ${row.line}`,
          },
          tx,
        )
        grants++
      }

      if (row.tags.length || row.source || row.note) {
        const patch = {
          tags: row.tags,
          source: row.source,
          note: row.note,
          updatedBy: params.actorId ?? null,
          updatedAt: new Date(),
        }
        await tx
          .insert(studentProfiles)
          .values({ tenantId: params.tenantId, userId: result.userId, ...patch })
          .onConflictDoUpdate({
            target: [studentProfiles.tenantId, studentProfiles.userId],
            set: patch,
          })
      }
    }
  })

  // Undangan dikirim setelah transaksi commit supaya email tidak pernah
  // mendahului akun yang mungkin di-rollback.
  if (tenant) {
    for (const invite of invites) {
      const token = newToken()
      await db.insert(passwordResets).values({
        id: newId('rst'),
        userId: invite.userId,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      })
      queueMail(
        setPasswordMail({
          to: invite.email,
          name: invite.name,
          url: `${config.publicBaseUrl}/reset?token=${encodeURIComponent(token)}`,
          brand: tenant.name,
          brandColor: (tenant.brand as any)?.primary,
          packageName: invite.packageName ?? undefined,
        }),
        { tenantId: params.tenantId },
      )
    }
  }

  return {
    ok: true,
    dryRun: false,
    total: parsed.total,
    valid: parsed.rows.length,
    created,
    existing,
    grants,
    errors: [],
    preview,
  }
}

const csvCell = (value: unknown) => {
  const text = value == null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Template CSV berisi header + contoh baris memakai paket tenant bila ada. */
export function studentImportTemplateCsv(packageNames: string[] = []) {
  const first = packageNames[0] ?? 'Paket TOEFL ITP'
  const second = packageNames[1] ?? first
  const rows = [
    ['Budi Santoso', 'budi@example.com', '081234567890', first, '', '', 'alumni;prioritas', 'Instagram', 'Contoh baris pertama'],
    ['Siti Aminah', 'siti@example.com', '', second, '45', '3', '', 'Referensi', ''],
  ]
  return (
    '\uFEFF' +
    [IMPORT_HEADERS, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') +
    '\r\n'
  )
}

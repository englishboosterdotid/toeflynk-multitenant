import { describe, expect, test } from 'bun:test'
import { parseTable, cell } from '../server/lib/csv'
import { accessGrantedMail, orderReminderMail } from '../server/services/mail'
import { isRemindable } from '../server/services/order-reminders'
import { parseStudentImport, studentImportTemplateCsv } from '../server/services/student-import'
import { normalizeVoucherCode, sanitizeVoucherPrefix, voucherCode } from '../server/services/vouchers'

describe('voucher code helpers', () => {
  test('normalisasi kode: kapital, tanpa spasi', () => {
    expect(normalizeVoucherCode('  akses-ab12cd ')).toBe('AKSES-AB12CD')
    expect(normalizeVoucherCode('akses - ab12cd')).toBe('AKSES-AB12CD')
  })

  test('prefix dibersihkan dan default AKSES', () => {
    expect(sanitizeVoucherPrefix('kelas agustus!')).toBe('KELASAGUST')
    expect(sanitizeVoucherPrefix('')).toBe('AKSES')
    expect(sanitizeVoucherPrefix(null)).toBe('AKSES')
    expect(sanitizeVoucherPrefix('abcdefghijklmnop')).toHaveLength(10)
  })

  test('kode tersusun dari prefix dan suffix kapital', () => {
    expect(voucherCode('kelas', 'ab12cd')).toBe('KELAS-AB12CD')
    expect(voucherCode(undefined, 'x9y8z7')).toBe('AKSES-X9Y8Z7')
  })
})

describe('student CSV import parsing', () => {
  const packages = [
    { id: 'pkg_itp', name: 'TOEFL ITP Full' },
    { id: 'pkg_ielts', name: 'IELTS Academic' },
  ]

  test('menerima alias header dan mencocokkan paket berdasarkan nama atau id', () => {
    const csv = [
      'name,email,whatsapp,package,duration_days,attempt_limit,tags,source,note',
      'Budi Santoso,budi@example.com,0812,toefl itp full,45,3,alumni;prioritas,Instagram,catatan',
      'Siti Aminah,siti@example.com,,PKG_IELTS,,,vip,,',
    ].join('\n')
    const result = parseStudentImport(csv, packages)
    expect(result.issues).toHaveLength(0)
    expect(result.rows).toHaveLength(2)
    expect(result.rows[0]).toMatchObject({
      line: 2,
      name: 'Budi Santoso',
      email: 'budi@example.com',
      phone: '0812',
      packageId: 'pkg_itp',
      packageName: 'TOEFL ITP Full',
      durationDays: 45,
      attemptLimit: 3,
      tags: ['alumni', 'prioritas'],
      source: 'Instagram',
      note: 'catatan',
    })
    expect(result.rows[1].packageId).toBe('pkg_ielts')
    expect(result.rows[1].durationDays).toBeNull()
    expect(result.rows[1].attemptLimit).toBeNull()
  })

  test('paket kosong berarti tanpa entitlement', () => {
    const csv = 'nama,email,paket\nBudi,budi@example.com,'
    const result = parseStudentImport(csv, packages)
    expect(result.issues).toHaveLength(0)
    expect(result.rows[0].packageId).toBeNull()
  })

  test('melaporkan semua masalah dengan nomor baris', () => {
    const csv = [
      'nama,email,paket,durasi_hari,kuota_percobaan',
      'A,bukan-email,Paket Hantu,abc,0',
      'Budi,budi@example.com,,10,',
      'Budi Lain,budi@example.com,,,',
    ].join('\n')
    const result = parseStudentImport(csv, packages)
    expect(result.rows).toHaveLength(0)
    const messages = result.issues.map((issue) => `${issue.line}: ${issue.message}`)
    expect(messages).toContain('2: Nama wajib diisi (minimal 2 karakter).')
    expect(messages).toContain('2: Email tidak valid.')
    expect(messages).toContain('2: Paket "Paket Hantu" tidak ditemukan.')
    expect(messages).toContain('2: Durasi hari harus bilangan bulat 1–3650.')
    expect(messages).toContain('2: Kuota percobaan harus bilangan bulat 1–100.')
    expect(messages).toContain('3: Durasi/kuota hanya berlaku bila kolom paket diisi.')
    expect(messages.some((message) => message.startsWith('4: Email duplikat di file'))).toBe(true)
  })

  test('header wajib dan file kosong', () => {
    expect(parseStudentImport('', packages).issues[0].message).toContain('File kosong')
    const noEmail = parseStudentImport('nama,paket\nBudi,', packages)
    expect(noEmail.issues.some((issue) => issue.message.includes('"email"'))).toBe(true)
    const noRows = parseStudentImport('nama,email\n', packages)
    expect(noRows.issues[0].message).toContain('Tidak ada baris data')
  })

  test('template CSV memakai header yang dikenali parser', () => {
    const csv = studentImportTemplateCsv(['TOEFL ITP Full', 'IELTS Academic'])
    const table = parseTable(csv)
    expect(table.headers).toContain('nama')
    expect(table.headers).toContain('email')
    expect(table.headers).toContain('paket')
    expect(cell(table, table.rows[0], 'paket')).toBe('TOEFL ITP Full')
    const parsed = parseStudentImport(csv, packages)
    expect(parsed.issues).toHaveLength(0)
    expect(parsed.rows).toHaveLength(2)
  })
})

describe('pending order reminder window', () => {
  const now = new Date('2026-12-17T10:00:00Z')
  const base = {
    status: 'pending',
    expiresAt: new Date('2026-12-17T11:00:00Z'),
    reminderSentAt: null as Date | null,
    createdAt: new Date('2026-12-16T10:00:00Z'),
  }

  test('mengingatkan pesanan pending yang akan kedaluwarsa dalam 90 menit', () => {
    expect(isRemindable(base, now)).toBe(true)
  })

  test('tidak mengingatkan yang masih lama, sudah lewat, sudah diingatkan, atau baru dibuat', () => {
    expect(isRemindable({ ...base, expiresAt: new Date('2026-12-17T12:00:00Z') }, now)).toBe(false)
    expect(isRemindable({ ...base, expiresAt: new Date('2026-12-17T09:59:00Z') }, now)).toBe(false)
    expect(isRemindable({ ...base, reminderSentAt: new Date('2026-12-17T09:00:00Z') }, now)).toBe(false)
    expect(isRemindable({ ...base, createdAt: new Date('2026-12-17T09:55:00Z') }, now)).toBe(false)
    expect(isRemindable({ ...base, status: 'fulfilled' }, now)).toBe(false)
  })
})

describe('email pengingat & akses manual', () => {
  test('pengingat memuat invoice, paket, dan tautan status', () => {
    const mail = orderReminderMail({
      to: 'budi@example.com',
      name: 'Budi <b>',
      brand: 'LPK Cerdas',
      invoiceNo: 'INV-20261217-ABC123',
      packageName: 'TOEFL ITP Full',
      amountLabel: 'Rp 75.000',
      expiresAt: '18 Desember 2026 10.00',
      url: 'https://contoh.id/lpkcerdas/status-pesanan?invoice=INV-20261217-ABC123&email=budi%40example.com',
    })
    expect(mail.subject).toContain('TOEFL ITP Full')
    expect(mail.html).toContain('INV-20261217-ABC123')
    expect(mail.html).toContain('Budi &lt;b&gt;')
    expect(mail.text).toContain('https://contoh.id/lpkcerdas/status-pesanan')
  })

  test('email akses manual memuat paket dan jumlah percobaan', () => {
    const mail = accessGrantedMail({
      to: 'siti@example.com',
      name: 'Siti',
      brand: 'LPK Cerdas',
      packageName: 'IELTS Academic',
      attempts: 3,
      expiresAt: '1/31/2027',
      url: 'https://contoh.id/lpkcerdas/app',
    })
    expect(mail.subject).toContain('IELTS Academic')
    expect(mail.html).toContain('IELTS Academic')
    expect(mail.html).toContain('3')
    expect(mail.text).toContain('https://contoh.id/lpkcerdas/app')
  })
})

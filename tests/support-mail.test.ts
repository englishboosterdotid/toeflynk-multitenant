import { describe, expect, test } from 'bun:test'
import { supportReplyMail } from '../server/services/mail'

const base = {
  to: 'siswa@lpkcerdas.id',
  name: 'Ayu Lestari',
  brand: 'LPK Cerdas',
  ticketSubject: 'Akses ujian belum muncul',
  url: 'https://toeflynk.id/lpkcerdas/app/bantuan',
}

describe('supportReplyMail', () => {
  test('subjek memuat tenant dan judul tiket', () => {
    const mail = supportReplyMail({ ...base, body: 'Sudah kami aktifkan.' })
    expect(mail.subject).toBe('Balasan dukungan — Akses ujian belum muncul — LPK Cerdas')
    expect(mail.html).toContain('LPK Cerdas')
    expect(mail.html).toContain(base.url)
  })

  test('escaping mencegah HTML dari balasan siswa/staf', () => {
    const mail = supportReplyMail({ ...base, body: '<script>alert(1)</script>\nCek lagi ya.' })
    expect(mail.html).not.toContain('<script>')
    expect(mail.html).toContain('&lt;script&gt;')
    expect(mail.html).toContain('<br />')
    // Versi teks tetap menjaga isi pesan apa adanya.
    expect(mail.text).toContain('<script>alert(1)</script>')
  })
})

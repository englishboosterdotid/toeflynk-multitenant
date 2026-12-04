import { describe, expect, test } from 'bun:test'
import { affiliatePayoutMail } from '../server/services/mail'
import { availableAffiliatePayoutIdr } from '../server/services/affiliate-payouts'

describe('availableAffiliatePayoutIdr', () => {
  test('komisi pending ikut dipesan sehingga tidak bisa diajukan dua kali', () => {
    expect(availableAffiliatePayoutIdr(500_000, 200_000)).toBe(300_000)
  })

  test('pengajuan ditolak melepaskan cadangan', () => {
    expect(availableAffiliatePayoutIdr(500_000, 0)).toBe(500_000)
  })

  test('tidak pernah menghasilkan angka negatif', () => {
    expect(availableAffiliatePayoutIdr(100_000, 300_000)).toBe(0)
  })
})

describe('affiliatePayoutMail', () => {
  const base = {
    to: 'afiliasi@lpkcerdas.id',
    name: 'Budi',
    brand: 'LPK Cerdas',
    amountIdr: 250_000,
    url: 'https://toeflynk.id/lpkcerdas/admin/afiliasi',
  }

  test('subjek dan isi membedakan disetujui vs ditolak', () => {
    const paid = affiliatePayoutMail({ ...base, decision: 'paid', proofUrl: 'https://bukti.example/1' })
    const rejected = affiliatePayoutMail({ ...base, decision: 'rejected', note: 'Rekening tidak cocok' })

    expect(paid.subject).toBe('Komisi afiliasi dibayar — LPK Cerdas')
    expect(paid.html).toContain('Bukti pembayaran')
    expect(rejected.subject).toBe('Pengajuan komisi afiliasi ditolak — LPK Cerdas')
    expect(rejected.text).toContain('Rekening tidak cocok')
  })

  test('escape HTML pada alasan penolakan', () => {
    const mail = affiliatePayoutMail({ ...base, decision: 'rejected', note: '<script>alert(1)</script>' })
    expect(mail.html).not.toContain('<script>')
    expect(mail.html).toContain('&lt;script&gt;')
  })
})

import { createContext, useContext, useEffect, useMemo, useState } from 'react'

export type Lang = 'id' | 'en'

const id = {
  common: {
    save: 'Simpan', cancel: 'Batal', delete: 'Hapus', edit: 'Ubah', create: 'Tambah', close: 'Tutup',
    search: 'Cari', loading: 'Memuat…', empty: 'Belum ada data', back: 'Kembali', next: 'Lanjut',
    submit: 'Kirim', publish: 'Publikasikan', preview: 'Pratinjau', logout: 'Keluar', login: 'Masuk',
    register: 'Daftar', email: 'Email', password: 'Kata sandi', name: 'Nama', phone: 'Nomor WhatsApp',
    status: 'Status', actions: 'Aksi', total: 'Total', price: 'Harga', date: 'Tanggal', all: 'Semua',
    yes: 'Ya', no: 'Tidak', copy: 'Salin', copied: 'Tersalin', download: 'Unduh', print: 'Cetak',
    upload: 'Unggah', optional: 'opsional', required: 'wajib', success: 'Berhasil disimpan',
    confirmDelete: 'Yakin ingin menghapus?', language: 'Bahasa', minutes: 'menit', questions: 'soal',
    active: 'Aktif', inactive: 'Nonaktif', draft: 'Draf', published: 'Terbit', view: 'Lihat',
  },
  nav: {
    dashboard: 'Dasbor', catalog: 'Katalog', history: 'Riwayat', students: 'Siswa', packages: 'Paket',
    exams: 'Ujian', orders: 'Pesanan', ledger: 'Mutasi Saldo', payouts: 'Pencairan', builder: 'Website',
    settings: 'Pengaturan', overview: 'Ringkasan', tenants: 'Reseller', templates: 'Template Ujian',
    bank: 'Bank Soal', scoring: 'Konversi Skor', audit: 'Audit', backToSite: 'Lihat Situs',
    studentArea: 'Area Siswa', adminArea: 'Panel Reseller', superArea: 'Panel Platform',
    refund: 'Refund', refunds: 'Pengajuan refund',
  },
  auth: {
    loginTitle: 'Masuk ke akun Anda', loginSubtitle: 'Kelola simulasi, siswa, dan sertifikat.',
    registerTitle: 'Buat akun baru', registerSubtitle: 'Mulai sebagai reseller atau siswa.',
    reseller: 'Saya reseller / lembaga', student: 'Saya siswa',
    tenantName: 'Nama lembaga', slug: 'Alamat mini (slug)', slugHint: 'Contoh: lpkcerdas → /lpkcerdas',
    alreadyHave: 'Sudah punya akun?', noAccount: 'Belum punya akun?', loginCta: 'Masuk',
    registerCta: 'Buat akun', tenantSlug: 'Kode lembaga',
    invalid: 'Email atau kata sandi salah', forgot: 'Lupa kata sandi?',
  },
  platform: {
    badge: 'White-label • Multi-tenant',
    heroTitle: 'Jalankan bisnis simulasi TOEFL, TOEIC & IELTS dengan brand Anda sendiri',
    heroSubtitle:
      'Setiap reseller mendapat mini-website /username, bank soal acak sesuai format resmi, anti-cheat berlapis, dan sertifikat ber-QR yang bisa diverifikasi.',
    ctaPrimary: 'Mulai sebagai reseller', ctaSecondary: 'Lihat demo',
    demoTitle: 'Akun demo', demoNote: 'Gunakan salah satu akun berikut untuk mencoba seluruh alur.',
    featuresTitle: 'Semua yang dibutuhkan untuk bisnis tes',
    f1: 'Mini-website per reseller', f1d: 'Alamat /username dengan builder drag & drop dan branding sendiri.',
    f2: 'Format ujian resmi', f2d: 'TOEFL ITP, TOEIC L&R, dan IELTS Academic dengan part dan tipe soal sebenarnya.',
    f3: 'Soal acak per attempt', f3d: 'Setiap peserta mendapat kombinasi soal berbeda sesuai kuota tiap part.',
    f4: 'Anti-cheat berlapis', f4d: 'Layar penuh, deteksi pindah tab, watermark, dan skor integritas.',
    f5: 'Sertifikat ber-QR', f5d: 'Verifikasi publik, tanda tangan digital, dan pencabutan sertifikat.',
    f6: 'Komisi otomatis', f6d: 'Platform memotong komisi per transaksi, saldo reseller bisa dicairkan.',
  },
  student: {
    greeting: 'Halo', myPackages: 'Paket saya', available: 'Tersedia', remaining: 'Sisa percobaan',
    validUntil: 'Berlaku sampai', startExam: 'Mulai ujian', continueExam: 'Lanjutkan ujian',
    noPackage: 'Belum ada paket aktif', buyNow: 'Beli paket', history: 'Riwayat ujian',
    noHistory: 'Belum ada ujian', score: 'Skor', viewResult: 'Lihat hasil', certificate: 'Sertifikat',
    examRules: 'Aturan ujian', ruleFullscreen: 'Ujian berjalan layar penuh. Keluar layar penuh dicatat sebagai pelanggaran.',
    ruleTab: 'Berpindah tab atau jendela akan dicatat dan menurunkan skor integritas.',
    ruleCopy: 'Menyalin, menempel, klik kanan, dan pintasan developer dinonaktifkan.',
    ruleAudio: 'Audio hanya dapat diputar satu kali.',
    ruleAuto: 'Ujian dikumpulkan otomatis saat waktu habis atau pelanggaran melebihi batas.',
    agree: 'Saya mengerti dan siap memulai', timeLeft: 'Sisa waktu', question: 'Soal', of: 'dari',
    answered: 'Terjawab', unanswered: 'Belum', flag: 'Tandai', submitExam: 'Kumpulkan ujian',
    submitConfirm: 'Kumpulkan sekarang? Jawaban tidak bisa diubah setelah dikirim.',
    autoSubmitted: 'Ujian dikumpulkan otomatis', integrity: 'Skor integritas', flagged: 'Ditandai',
    waitingGrade: 'Menunggu penilaian pengajar', backToDashboard: 'Kembali ke dasbor',
    violation: 'Pelanggaran tercatat', fullscreenRequired: 'Klik untuk masuk mode layar penuh',
    enterFullscreen: 'Masuk layar penuh', section: 'Bagian', instructions: 'Petunjuk',
    essayPlaceholder: 'Tulis jawaban Anda di sini…', words: 'kata', orderTitle: 'Pesanan saya',
    payNow: 'Bayar sekarang', paid: 'Lunas', pending: 'Menunggu pembayaran',
  },
  result: {
    title: 'Hasil ujian', totalScore: 'Skor total', band: 'Band', sections: 'Per bagian',
    correct: 'Benar', integrity: 'Integritas', violations: 'Pelanggaran', certificate: 'Sertifikat',
    verify: 'Verifikasi', print: 'Cetak sertifikat', pending: 'Sebagian jawaban menunggu penilaian manual.',
    notFound: 'Hasil tidak ditemukan',
  },
  reseller: {
    revenue: 'Pendapatan', monthRevenue: 'Bulan ini', balance: 'Saldo', students: 'Siswa',
    attempts: 'Ujian dikerjakan', flagged: 'Ditandai', recentOrders: 'Pesanan terbaru',
    recentAttempts: 'Ujian terbaru', trend: 'Tren pendapatan', noStudents: 'Belum ada siswa',
    addPackage: 'Tambah paket', packageName: 'Nama paket', exam: 'Ujian', durationDays: 'Masa aktif (hari)',
    attemptLimit: 'Jumlah percobaan', features: 'Fitur (satu per baris)', activate: 'Aktifkan',
    offering: 'Program ujian', addOffering: 'Tambah program', template: 'Template',
    chooseTemplate: 'Pilih template resmi', title: 'Judul program', requestPayout: 'Ajukan pencairan',
    amount: 'Jumlah', bank: 'Bank', accountNumber: 'Nomor rekening', holder: 'Nama pemilik',
    review: 'Tinjau', integrity: 'Integritas', invalidate: 'Batalkan attempt', reason: 'Alasan',
    grade: 'Beri nilai', gradeHint: 'Nilai 0–9 untuk Writing/Speaking', certificates: 'Sertifikat',
    revoke: 'Cabut', revokeReason: 'Alasan pencabutan', brand: 'Branding', logo: 'Logo',
    primaryColor: 'Warna utama', siteTitle: 'Judul situs', siteDescription: 'Deskripsi situs',
    builderHint: 'Susun halaman dengan drag & drop. Perubahan tersimpan otomatis sebagai draf.',
    payoutPending: 'Menunggu review', payoutPaid: 'Dibayar', payoutRejected: 'Ditolak',
    minPayout: 'Minimal Rp 50.000', copied: 'Tautan disalin',
  },
  super: {
    gmv: 'Total transaksi', commission: 'Komisi platform', tenants: 'Reseller aktif',
    users: 'Pengguna', pendingPayouts: 'Pencairan menunggu', commissionBps: 'Komisi (basis poin)',
    suspend: 'Suspend', activate: 'Aktifkan', templateEditor: 'Editor template',
    sections: 'Bagian', parts: 'Part', addSection: 'Tambah bagian', addPart: 'Tambah part',
    questionCount: 'Jumlah soal', groupMode: 'Mode grup', groupCount: 'Jumlah grup',
    perGroup: 'Soal per grup', poolMin: 'Pool minimum', activateTemplate: 'Aktifkan template',
    clone: 'Duplikat versi', problems: 'Masalah validasi', addQuestion: 'Tambah soal',
    stem: 'Pertanyaan', options: 'Pilihan', correct: 'Kunci', difficulty: 'Kesulitan',
    family: 'Part', group: 'Grup / passage', explanation: 'Pembahasan', retire: 'Nonaktifkan',
    approve: 'Setujui', reject: 'Tolak', proof: 'Bukti transfer', scoreProfile: 'Profil skor',
  },
  builder: {
    blocks: 'Blok', addBlock: 'Tambah blok', theme: 'Tema', device: 'Perangkat',
    desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile', undo: 'Urungkan', redo: 'Ulangi',
    duplicate: 'Duplikat', remove: 'Hapus blok', saved: 'Draf tersimpan', saving: 'Menyimpan…',
    publish: 'Publikasikan', published: 'Situs diperbarui', preview: 'Pratinjau',
    emptyCanvas: 'Tarik blok dari panel kiri untuk mulai.', selectBlock: 'Pilih blok untuk mengedit.',
    columns: 'Kolom', addColumn: 'Tambah kolom', text: 'Teks', image: 'Gambar', link: 'Tautan',
    color: 'Warna', padding: 'Jarak atas-bawah', align: 'Perataan', background: 'Latar',
  },
  status: {
    in_progress: 'Berlangsung', submitted: 'Dikumpulkan', graded: 'Dinilai', expired: 'Kedaluwarsa',
    invalidated: 'Dibatalkan', pending: 'Menunggu', paid: 'Lunas', fulfilled: 'Selesai',
    failed: 'Gagal', refunded: 'Dikembalikan', valid: 'Valid', revoked: 'Dicabut',
    approved: 'Disetujui', rejected: 'Ditolak', active: 'Aktif', suspended: 'Ditangguhkan',
    retired: 'Pensiun', easy: 'Mudah', medium: 'Sedang', hard: 'Sulit',
  },
  footer: { rights: 'Semua hak dilindungi.', powered: 'Ditenagai Toeflynk' },
}

const en: typeof id = {
  common: {
    save: 'Save', cancel: 'Cancel', delete: 'Delete', edit: 'Edit', create: 'Add', close: 'Close',
    search: 'Search', loading: 'Loading…', empty: 'No data yet', back: 'Back', next: 'Next',
    submit: 'Submit', publish: 'Publish', preview: 'Preview', logout: 'Sign out', login: 'Sign in',
    register: 'Sign up', email: 'Email', password: 'Password', name: 'Name', phone: 'WhatsApp number',
    status: 'Status', actions: 'Actions', total: 'Total', price: 'Price', date: 'Date', all: 'All',
    yes: 'Yes', no: 'No', copy: 'Copy', copied: 'Copied', download: 'Download', print: 'Print',
    upload: 'Upload', optional: 'optional', required: 'required', success: 'Saved successfully',
    confirmDelete: 'Delete this item?', language: 'Language', minutes: 'minutes', questions: 'questions',
    active: 'Active', inactive: 'Inactive', draft: 'Draft', published: 'Published', view: 'View',
  },
  nav: {
    dashboard: 'Dashboard', catalog: 'Catalog', history: 'History', students: 'Students', packages: 'Packages',
    exams: 'Exams', orders: 'Orders', ledger: 'Ledger', payouts: 'Payouts', builder: 'Website',
    settings: 'Settings', overview: 'Overview', tenants: 'Resellers', templates: 'Exam templates',
    bank: 'Question bank', scoring: 'Score conversion', audit: 'Audit', backToSite: 'View site',
    studentArea: 'Student area', adminArea: 'Reseller panel', superArea: 'Platform panel',
    refund: 'Refund', refunds: 'Refund requests',
  },
  auth: {
    loginTitle: 'Sign in to your account', loginSubtitle: 'Manage simulations, students, and certificates.',
    registerTitle: 'Create an account', registerSubtitle: 'Start as a reseller or a student.',
    reseller: 'I am a reseller / institution', student: 'I am a student',
    tenantName: 'Institution name', slug: 'Mini address (slug)', slugHint: 'Example: lpkcerdas → /lpkcerdas',
    alreadyHave: 'Already have an account?', noAccount: 'No account yet?', loginCta: 'Sign in',
    registerCta: 'Create account', tenantSlug: 'Institution code',
    invalid: 'Incorrect email or password', forgot: 'Forgot password?',
  },
  platform: {
    badge: 'White-label • Multi-tenant',
    heroTitle: 'Run your own TOEFL, TOEIC & IELTS simulation business',
    heroSubtitle:
      'Every reseller gets a /username mini-site, official-format randomized question banks, layered anti-cheat, and verifiable QR certificates.',
    ctaPrimary: 'Start as a reseller', ctaSecondary: 'See the demo',
    demoTitle: 'Demo accounts', demoNote: 'Use one of these accounts to try the full flow.',
    featuresTitle: 'Everything you need to run a test business',
    f1: 'Mini-site per reseller', f1d: 'A /username address with a drag & drop builder and custom branding.',
    f2: 'Official exam format', f2d: 'TOEFL ITP, TOEIC L&R, and IELTS Academic with real parts and item types.',
    f3: 'Randomized per attempt', f3d: 'Every candidate receives a different set matching each part quota.',
    f4: 'Layered anti-cheat', f4d: 'Fullscreen, tab-switch detection, watermark, and integrity scoring.',
    f5: 'QR certificates', f5d: 'Public verification, digital signature, and revocation.',
    f6: 'Automatic commission', f6d: 'The platform takes a cut per transaction; reseller balance is withdrawable.',
  },
  student: {
    greeting: 'Hello', myPackages: 'My packages', available: 'Available', remaining: 'Attempts left',
    validUntil: 'Valid until', startExam: 'Start exam', continueExam: 'Resume exam',
    noPackage: 'No active package', buyNow: 'Buy package', history: 'Exam history',
    noHistory: 'No attempts yet', score: 'Score', viewResult: 'View result', certificate: 'Certificate',
    examRules: 'Exam rules', ruleFullscreen: 'The exam runs in fullscreen. Leaving fullscreen is recorded.',
    ruleTab: 'Switching tabs or windows is recorded and lowers your integrity score.',
    ruleCopy: 'Copy, paste, right-click, and developer shortcuts are disabled.',
    ruleAudio: 'Audio can only be played once.',
    ruleAuto: 'The exam auto-submits when time runs out or violations exceed the limit.',
    agree: 'I understand and I am ready', timeLeft: 'Time left', question: 'Question', of: 'of',
    answered: 'Answered', unanswered: 'Unanswered', flag: 'Flag', submitExam: 'Submit exam',
    submitConfirm: 'Submit now? Answers cannot be changed after submission.',
    autoSubmitted: 'Exam submitted automatically', integrity: 'Integrity score', flagged: 'Flagged',
    waitingGrade: 'Waiting for teacher grading', backToDashboard: 'Back to dashboard',
    violation: 'Violation recorded', fullscreenRequired: 'Click to enter fullscreen mode',
    enterFullscreen: 'Enter fullscreen', section: 'Section', instructions: 'Instructions',
    essayPlaceholder: 'Write your answer here…', words: 'words', orderTitle: 'My orders',
    payNow: 'Pay now', paid: 'Paid', pending: 'Awaiting payment',
  },
  result: {
    title: 'Exam result', totalScore: 'Total score', band: 'Band', sections: 'By section',
    correct: 'Correct', integrity: 'Integrity', violations: 'Violations', certificate: 'Certificate',
    verify: 'Verify', print: 'Print certificate', pending: 'Some answers are awaiting manual grading.',
    notFound: 'Result not found',
  },
  reseller: {
    revenue: 'Revenue', monthRevenue: 'This month', balance: 'Balance', students: 'Students',
    attempts: 'Attempts', flagged: 'Flagged', recentOrders: 'Recent orders',
    recentAttempts: 'Recent attempts', trend: 'Revenue trend', noStudents: 'No students yet',
    addPackage: 'Add package', packageName: 'Package name', exam: 'Exam', durationDays: 'Validity (days)',
    attemptLimit: 'Attempts included', features: 'Features (one per line)', activate: 'Activate',
    offering: 'Exam programs', addOffering: 'Add program', template: 'Template',
    chooseTemplate: 'Choose an official template', title: 'Program title', requestPayout: 'Request payout',
    amount: 'Amount', bank: 'Bank', accountNumber: 'Account number', holder: 'Account holder',
    review: 'Review', integrity: 'Integrity', invalidate: 'Invalidate attempt', reason: 'Reason',
    grade: 'Grade', gradeHint: 'Score 0–9 for Writing/Speaking', certificates: 'Certificates',
    revoke: 'Revoke', revokeReason: 'Revocation reason', brand: 'Branding', logo: 'Logo',
    primaryColor: 'Primary color', siteTitle: 'Site title', siteDescription: 'Site description',
    builderHint: 'Drag and drop to build your page. Changes autosave as a draft.',
    payoutPending: 'Awaiting review', payoutPaid: 'Paid', payoutRejected: 'Rejected',
    minPayout: 'Minimum IDR 50,000', copied: 'Link copied',
  },
  super: {
    gmv: 'Gross volume', commission: 'Platform commission', tenants: 'Active resellers',
    users: 'Users', pendingPayouts: 'Pending payouts', commissionBps: 'Commission (bps)',
    suspend: 'Suspend', activate: 'Activate', templateEditor: 'Template editor',
    sections: 'Sections', parts: 'Parts', addSection: 'Add section', addPart: 'Add part',
    questionCount: 'Question count', groupMode: 'Group mode', groupCount: 'Group count',
    perGroup: 'Questions per group', poolMin: 'Minimum pool', activateTemplate: 'Activate template',
    clone: 'Clone version', problems: 'Validation issues', addQuestion: 'Add question',
    stem: 'Question', options: 'Options', correct: 'Answer key', difficulty: 'Difficulty',
    family: 'Part', group: 'Group / passage', explanation: 'Explanation', retire: 'Retire',
    approve: 'Approve', reject: 'Reject', proof: 'Transfer proof', scoreProfile: 'Score profile',
  },
  builder: {
    blocks: 'Blocks', addBlock: 'Add block', theme: 'Theme', device: 'Device',
    desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile', undo: 'Undo', redo: 'Redo',
    duplicate: 'Duplicate', remove: 'Remove block', saved: 'Draft saved', saving: 'Saving…',
    publish: 'Publish', published: 'Site updated', preview: 'Preview',
    emptyCanvas: 'Drag a block from the left panel to start.', selectBlock: 'Select a block to edit.',
    columns: 'Columns', addColumn: 'Add column', text: 'Text', image: 'Image', link: 'Link',
    color: 'Color', padding: 'Vertical padding', align: 'Alignment', background: 'Background',
  },
  status: {
    in_progress: 'In progress', submitted: 'Submitted', graded: 'Graded', expired: 'Expired',
    invalidated: 'Invalidated', pending: 'Pending', paid: 'Paid', fulfilled: 'Fulfilled',
    failed: 'Failed', refunded: 'Refunded', valid: 'Valid', revoked: 'Revoked',
    approved: 'Approved', rejected: 'Rejected', active: 'Active', suspended: 'Suspended',
    retired: 'Retired', easy: 'Easy', medium: 'Medium', hard: 'Hard',
  },
  footer: { rights: 'All rights reserved.', powered: 'Powered by Toeflynk' },
}

const dict = { id, en }

interface I18nValue {
  lang: Lang
  setLang: (lang: Lang) => void
  t: (key: string, params?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nValue | null>(null)

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const stored = localStorage.getItem('lang')
    return stored === 'en' ? 'en' : 'id'
  })

  useEffect(() => {
    localStorage.setItem('lang', lang)
    document.documentElement.lang = lang
  }, [lang])

  const value = useMemo<I18nValue>(() => {
    const t = (key: string, params?: Record<string, string | number>) => {
      const parts = key.split('.')
      let node: any = dict[lang]
      for (const part of parts) node = node?.[part]
      if (typeof node !== 'string') {
        let fallback: any = dict.id
        for (const part of parts) fallback = fallback?.[part]
        node = typeof fallback === 'string' ? fallback : key
      }
      if (!params) return node
      return Object.entries(params).reduce(
        (acc, [k, v]) => acc.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v)),
        node,
      )
    }
    return { lang, setLang: setLangState, t }
  }, [lang])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n harus dipakai di dalam I18nProvider')
  return ctx
}

/** Penerjemah ringkas per halaman: tr('Teks Indonesia', 'English text'). */
export function useTr() {
  const { lang } = useI18n()
  return (id: string, en: string) => (lang === 'en' ? en : id)
}

export const locale = (lang: Lang) => (lang === 'en' ? 'en-US' : 'id-ID')

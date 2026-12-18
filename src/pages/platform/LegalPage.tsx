import { ArrowLeft, FileText, ShieldCheck, Undo2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useI18n, useTr } from '../../lib/i18n'

type LegalKind = 'terms' | 'privacy' | 'refund'

const UPDATED = '18 Desember 2026'
const CONTACT_EMAIL = 'support@toeflynk.id'

const CONTENT: Record<
  LegalKind,
  { title: string; intro: string; icon: typeof FileText; sections: { heading: string; paragraphs?: string[]; bullets?: string[] }[] }
> = {
  terms: {
    title: 'Syarat & Ketentuan',
    icon: FileText,
    intro:
      'Dokumen ini mengatur penggunaan platform Toeflynk. Dengan membuat akun atau menggunakan layanan, Anda dianggap telah membaca dan menyetujui syarat berikut.',
    sections: [
      {
        heading: '1. Ruang lingkup layanan',
        paragraphs: [
          'Toeflynk adalah platform perangkat lunak white-label yang memungkinkan lembaga pendidikan (selanjutnya "Penyelenggara") menyelenggarakan simulasi TOEFL ITP, TOEIC, dan IELTS secara daring, termasuk penjualan paket, pelaksanaan ujian, penilaian, dan penerbitan sertifikat.',
          'Setiap halaman dengan alamat /:slug (misalnya /lpkcerdas) dioperasikan oleh Penyelenggara masing-masing. Penyelenggara bertanggung jawab atas konten, harga, jadwal, mutu layanan pendidikan, serta pemenuhan kewajiban pajak dan perizinan usahanya sendiri.',
        ],
      },
      {
        heading: '2. Akun dan keamanan',
        bullets: [
          'Pengguna wajib memberikan data yang benar dan menjaga kerahasiaan kata sandi serta kode verifikasi dua langkah.',
          'Pengguna bertanggung jawab atas seluruh aktivitas yang terjadi pada akunnya.',
          'Toeflynk dapat menangguhkan akun yang melanggar ketentuan ini atau digunakan untuk tindakan melawan hukum.',
        ],
      },
      {
        heading: '3. Pembayaran dan akses',
        bullets: [
          'Pembelian paket diproses melalui mitra pembayaran resmi (Midtrans). Akses paket aktif setelah pembayaran terkonfirmasi.',
          'Harga, masa berlaku, dan kuota percobaan setiap paket ditetapkan oleh Penyelenggara dan tercantum pada halaman paket.',
          'Ketentuan pengembalian dana mengikuti Kebijakan Refund yang merupakan bagian tidak terpisahkan dari dokumen ini.',
        ],
      },
      {
        heading: '4. Penggunaan yang dilarang',
        bullets: [
          'Melakukan kecurangan ujian, termasuk menyalin soal, bekerja sama secara tidak sah, menggunakan perangkat lain untuk mencari jawaban, atau mengakali mekanisme pengawasan.',
          'Mengakses sistem secara tidak sah, memindai, menyalin massal, atau membebani layanan secara sengaja.',
          'Menerbitkan ulang, menjual, atau mendistribusikan soal, sertifikat, atau materi berhak cipta tanpa izin tertulis.',
        ],
      },
      {
        heading: '5. Kekayaan intelektual',
        paragraphs: [
          'Perangkat lunak, merek, dan desain Toeflynk adalah milik pengelola platform. Materi ujian, logo, dan konten yang diunggah Penyelenggara tetap menjadi milik Penyelenggara, dan Penyelenggara memberi izin kepada platform untuk menampilkan serta memprosesnya guna menjalankan layanan.',
        ],
      },
      {
        heading: '6. Batasan tanggung jawab',
        paragraphs: [
          'Layanan disediakan "sebagaimana adanya". Toeflynk berupaya menjaga ketersediaan dan keakuratan layanan, tetapi tidak menjamin layanan bebas gangguan. Hasil simulasi bersifat latihan dan tidak menggantikan sertifikat resmi dari lembaga penyelenggara tes seperti ETS atau IDP.',
          'Sepanjang diizinkan hukum, Toeflynk tidak bertanggung jawab atas kerugian tidak langsung yang timbul dari penggunaan layanan. Tanggung jawab platform atas kerugian langsung dibatasi pada jumlah yang dibayarkan untuk layanan terkait dalam 12 bulan terakhir.',
        ],
      },
      {
        heading: '7. Perubahan dan hukum yang berlaku',
        paragraphs: [
          'Ketentuan ini dapat diperbarui sewaktu-waktu dan perubahan berlaku setelah dipublikasikan di halaman ini. Dokumen ini diatur oleh hukum Republik Indonesia.',
          `Pertanyaan mengenai ketentuan ini dapat dikirim ke ${CONTACT_EMAIL}. Untuk layanan ujian tertentu, hubungi kontak Penyelenggara yang tercantum di halaman lembaga.`,
        ],
      },
    ],
  },
  privacy: {
    title: 'Kebijakan Privasi',
    icon: ShieldCheck,
    intro:
      'Kebijakan ini menjelaskan bagaimana data pribadi dikumpulkan, digunakan, disimpan, dan dilindungi saat Anda menggunakan Toeflynk, sesuai Undang-Undang Perlindungan Data Pribadi (UU No. 27/2022).',
    sections: [
      {
        heading: '1. Data yang kami kumpulkan',
        bullets: [
          'Identitas dan kontak: nama, email, nomor telepon/WhatsApp, dan nama lembaga.',
          'Data ujian: jawaban, skor, waktu pengerjaan, pelanggaran integritas, serta sertifikat yang diterbitkan.',
          'Data teknis: alamat IP, jenis peramban/perangkat, dan log keamanan (sesi masuk, aktivitas akun).',
          'Data transaksi: nomor invoice, paket, nominal, dan status pembayaran. Data kartu atau rekening dibayar langsung kepada penyedia pembayaran dan tidak disimpan di server kami.',
        ],
      },
      {
        heading: '2. Tujuan pemrosesan',
        bullets: [
          'Menyediakan layanan: membuat akun, mengaktifkan paket, melaksanakan ujian, menilai hasil, dan menerbitkan sertifikat.',
          'Keamanan: mencegah kecurangan ujian, penyalahgunaan akun, dan serangan siber.',
          'Komunikasi: mengirim email transaksional (undangan, struk, sertifikat, pengingat pembayaran, pengumuman lembaga).',
          'Peningkatan layanan: analitik agregat yang tidak mengidentifikasi individu.',
        ],
      },
      {
        heading: '3. Berbagi data',
        paragraphs: [
          'Data hanya dibagikan kepada pihak yang diperlukan untuk menjalankan layanan: Penyelenggara lembaga tempat Anda terdaftar, penyedia pembayaran (Midtrans), penyedia pengiriman email, serta penyedia infrastruktur hosting dan penyimpanan berkas. Kami tidak menjual data pribadi kepada pihak ketiga.',
        ],
      },
      {
        heading: '4. Penyimpanan dan keamanan',
        bullets: [
          'Kata sandi disimpan dalam bentuk hash (bcrypt) dan tidak pernah disimpan dalam bentuk teks biasa.',
          'Verifikasi dua langkah (TOTP) tersedia untuk melindungi akun; kode pemulihan disimpan dalam bentuk hash.',
          'Akses data dibatasi berdasarkan peran dan tenant; setiap tenant hanya dapat mengakses data miliknya sendiri.',
        ],
      },
      {
        heading: '5. Retensi data',
        paragraphs: [
          'Data disimpan selama akun aktif dan selama diperlukan untuk memenuhi kewajiban hukum, akuntansi, atau penyelesaian sengketa. Log email yang sudah terkirim dibersihkan secara berkala, dan data yang tidak lagi diperlukan dihapus atau dianonimkan.',
        ],
      },
      {
        heading: '6. Hak Anda sebagai subjek data',
        bullets: [
          'Meminta akses dan salinan data pribadi Anda.',
          'Memperbaiki data yang tidak akurat melalui halaman akun atau dengan menghubungi Penyelenggara.',
          'Meminta penghapusan akun dan data terkait, sepanjang tidak bertentangan dengan kewajiban hukum.',
          'Menarik persetujuan atau mengajukan keberatan atas pemrosesan tertentu.',
        ],
      },
      {
        heading: '7. Kontak',
        paragraphs: [
          `Permintaan terkait data pribadi dapat dikirim ke ${CONTACT_EMAIL} atau kepada kontak Penyelenggara lembaga Anda. Kami akan menanggapi dalam waktu yang wajar sesuai ketentuan yang berlaku.`,
        ],
      },
    ],
  },
  refund: {
    title: 'Kebijakan Refund',
    icon: Undo2,
    intro:
      'Kebijakan ini menjelaskan ketentuan pengembalian dana untuk pembelian paket simulasi di Toeflynk. Paket merupakan produk digital yang aksesnya langsung aktif setelah pembayaran terkonfirmasi.',
    sections: [
      {
        heading: '1. Prinsip umum',
        bullets: [
          'Pembayaran yang sudah berhasil dan akses paket sudah digunakan (misalnya sudah memulai atau mengerjakan ujian) pada umumnya tidak dapat dikembalikan.',
          'Setiap Penyelenggara dapat menetapkan kebijakan tambahan; hubungi kontak lembaga yang tercantum di halaman mereka.',
        ],
      },
      {
        heading: '2. Kondisi yang dapat diajukan refund',
        bullets: [
          'Pembayaran ganda untuk pesanan yang sama.',
          'Pembayaran berhasil tetapi akses paket tidak aktif dalam 1×24 jam setelah konfirmasi dan tidak dapat diselesaikan oleh Penyelenggara.',
          'Pembayaran diterima untuk pesanan yang sudah kedaluwarsa atau dibatalkan.',
          'Kesalahan nominal atau transaksi yang tidak Anda lakukan (disertai bukti pendukung).',
        ],
      },
      {
        heading: '3. Cara mengajukan',
        bullets: [
          'Ajukan permintaan maksimal 7 hari kalender setelah tanggal pembayaran.',
          'Sertakan nomor invoice (format INV-YYYYMMDD-XXXXXX), email pembelian, dan bukti pembayaran.',
          'Kirim melalui menu Bantuan/Dukungan di dasbor siswa atau ke kontak Penyelenggara.',
        ],
      },
      {
        heading: '4. Proses dan waktu',
        paragraphs: [
          'Permintaan akan ditinjau maksimal 5 hari kerja. Jika disetujui, dana dikembalikan ke metode pembayaran asal melalui penyedia pembayaran (Midtrans) dalam 7–14 hari kerja tergantung bank penerbit. Biaya administrasi bank dapat dipotong sesuai ketentuan penyedia pembayaran.',
          'Jika pembayaran dibalik (refund/chargeback) oleh penyedia pembayaran, akses paket dan sertifikat terkait dapat dinonaktifkan.',
        ],
      },
      {
        heading: '5. Kontak',
        paragraphs: [
          `Pertanyaan tentang kebijakan ini dapat dikirim ke ${CONTACT_EMAIL}. Untuk pembelian di lembaga tertentu, Penyelenggara lembaga tersebut adalah pihak yang memproses refund.`,
        ],
      },
    ],
  },
}

const CONTENT_EN: Record<LegalKind, { title: string; intro: string; sections: { heading: string; paragraphs?: string[]; bullets?: string[] }[] }> = {
  terms: {
    title: 'Terms & Conditions',
    intro:
      'These terms govern your use of the Toeflynk platform. By creating an account or using the service, you agree to the terms below.',
    sections: [
      {
        heading: '1. Scope of service',
        paragraphs: [
          'Toeflynk is a white-label software platform that lets educational institutions ("Organisers") run online TOEFL ITP, TOEIC, and IELTS simulations, including package sales, exam delivery, scoring, and certificate issuance.',
          'Each /:slug page (e.g. /lpkcerdas) is operated by its respective Organiser, who is responsible for content, pricing, schedules, educational quality, and its own tax and licensing obligations.',
        ],
      },
      {
        heading: '2. Accounts and security',
        bullets: [
          'You must provide accurate information and keep your password and two-step verification codes confidential.',
          'You are responsible for all activity on your account.',
          'Toeflynk may suspend accounts that violate these terms or are used for unlawful activity.',
        ],
      },
      {
        heading: '3. Payments and access',
        bullets: [
          'Package purchases are processed by our payment partner (Midtrans). Access activates once payment is confirmed.',
          'Prices, validity periods, and attempt quotas are set by the Organiser and shown on the package page.',
          'Refunds follow the Refund Policy, which forms part of these terms.',
        ],
      },
      {
        heading: '4. Prohibited use',
        bullets: [
          'Cheating on exams, including copying questions, unauthorised collaboration, using other devices to look up answers, or circumventing proctoring.',
          'Unauthorised access, scanning, bulk copying, or intentionally overloading the service.',
          'Republishing, selling, or distributing questions, certificates, or copyrighted materials without written permission.',
        ],
      },
      {
        heading: '5. Intellectual property',
        paragraphs: [
          'Toeflynk software, brands, and designs belong to the platform operator. Exam materials, logos, and content uploaded by Organisers remain theirs, and Organisers grant the platform a licence to display and process them to operate the service.',
        ],
      },
      {
        heading: '6. Limitation of liability',
        paragraphs: [
          'The service is provided "as is". Toeflynk strives to keep it available and accurate but does not guarantee uninterrupted service. Simulation results are for practice and do not replace official certificates from test owners such as ETS or IDP.',
          'To the extent permitted by law, Toeflynk is not liable for indirect losses arising from use of the service. Direct liability is limited to amounts paid for the relevant service in the preceding 12 months.',
        ],
      },
      {
        heading: '7. Changes and governing law',
        paragraphs: [
          'These terms may be updated from time to time and changes take effect once published on this page. This document is governed by the laws of the Republic of Indonesia.',
          `Questions about these terms can be sent to ${CONTACT_EMAIL}. For specific exam services, contact the Organiser listed on their institution page.`,
        ],
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    intro:
      'This policy explains how personal data is collected, used, stored, and protected when you use Toeflynk, in accordance with Indonesia’s Personal Data Protection Law (Law No. 27/2022).',
    sections: [
      {
        heading: '1. Data we collect',
        bullets: [
          'Identity and contact details: name, email, phone/WhatsApp number, and institution name.',
          'Exam data: answers, scores, timing, integrity violations, and issued certificates.',
          'Technical data: IP address, browser/device type, and security logs (sessions, account activity).',
          'Transaction data: invoice number, package, amount, and payment status. Card or bank details are handled directly by the payment provider and are not stored on our servers.',
        ],
      },
      {
        heading: '2. Purposes of processing',
        bullets: [
          'Providing the service: creating accounts, activating packages, running exams, scoring results, and issuing certificates.',
          'Security: preventing exam fraud, account abuse, and cyber attacks.',
          'Communication: sending transactional emails (invitations, receipts, certificates, payment reminders, institution announcements).',
          'Service improvement: aggregate analytics that do not identify individuals.',
        ],
      },
      {
        heading: '3. Data sharing',
        paragraphs: [
          'Data is shared only with parties needed to run the service: the Organiser of your institution, the payment provider (Midtrans), the email delivery provider, and hosting and file storage providers. We do not sell personal data to third parties.',
        ],
      },
      {
        heading: '4. Storage and security',
        bullets: [
          'Passwords are stored as bcrypt hashes and never in plain text.',
          'Two-step verification (TOTP) is available; recovery codes are stored as hashes.',
          'Data access is role- and tenant-scoped; each tenant can only access its own data.',
        ],
      },
      {
        heading: '5. Data retention',
        paragraphs: [
          'Data is kept while your account is active and as long as needed to meet legal, accounting, or dispute-resolution obligations. Sent email logs are purged periodically, and data no longer needed is deleted or anonymised.',
        ],
      },
      {
        heading: '6. Your rights as a data subject',
        bullets: [
          'Request access to and a copy of your personal data (available in Account Security → Download my data).',
          'Correct inaccurate data via your account or by contacting the Organiser.',
          'Request deletion of your account and related data, where not contrary to legal obligations.',
          'Withdraw consent or object to certain processing.',
        ],
      },
      {
        heading: '7. Contact',
        paragraphs: [
          `Privacy requests can be sent to ${CONTACT_EMAIL} or to your Organiser’s contact. We will respond within a reasonable time as required by applicable law.`,
        ],
      },
    ],
  },
  refund: {
    title: 'Refund Policy',
    intro:
      'This policy explains refunds for simulation package purchases on Toeflynk. Packages are digital products whose access activates immediately after payment confirmation.',
    sections: [
      {
        heading: '1. General principle',
        bullets: [
          'Payments that succeeded where package access has already been used (e.g. an exam has been started or taken) are generally non-refundable.',
          'Each Organiser may set additional policies; contact the institution listed on their page.',
        ],
      },
      {
        heading: '2. Eligible refund cases',
        bullets: [
          'Duplicate payment for the same order.',
          'Payment succeeded but package access was not activated within 24 hours of confirmation and cannot be resolved by the Organiser.',
          'Payment received for an expired or cancelled order.',
          'Incorrect amount or a transaction you did not make (with supporting evidence).',
        ],
      },
      {
        heading: '3. How to request',
        bullets: [
          'Submit the request within 7 calendar days of the payment date.',
          'Include the invoice number (format INV-YYYYMMDD-XXXXXX), purchase email, and proof of payment.',
          'Send it via the Help/Support menu in the student dashboard or to the Organiser’s contact.',
        ],
      },
      {
        heading: '4. Process and timing',
        paragraphs: [
          'Requests are reviewed within 5 business days. If approved, funds are returned to the original payment method via the payment provider (Midtrans) within 7–14 business days depending on the issuing bank. Bank fees may be deducted per the payment provider’s terms.',
          'If a payment is reversed (refund/chargeback) by the payment provider, the related package access and certificates may be deactivated.',
        ],
      },
      {
        heading: '5. Contact',
        paragraphs: [
          `Questions about this policy can be sent to ${CONTACT_EMAIL}. For purchases at a specific institution, that Organiser processes the refund.`,
        ],
      },
    ],
  },
}

export default function LegalPage({ kind }: { kind: LegalKind }) {
  const { lang } = useI18n()
  const tr = useTr()
  const base = CONTENT[kind]
  const doc = lang === 'en' ? { ...CONTENT_EN[kind], icon: base.icon } : base
  const Icon = doc.icon
  const links: { kind: LegalKind; label: string; en: string }[] = [
    { kind: 'terms', label: 'Syarat & Ketentuan', en: 'Terms & Conditions' },
    { kind: 'privacy', label: 'Kebijakan Privasi', en: 'Privacy Policy' },
    { kind: 'refund', label: 'Kebijakan Refund', en: 'Refund Policy' },
  ]

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-5 py-4">
          <Link to="/" className="flex items-center gap-2 text-sm font-semibold text-ink-600 hover:text-ink-900">
            <ArrowLeft size={16} /> Toeflynk
          </Link>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Legal</span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-8">
        <div className="card p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-600">
              <Icon size={20} />
            </span>
            <div>
              <h1 className="text-2xl font-extrabold">{doc.title}</h1>
              <p className="text-xs text-ink-400">{tr('Terakhir diperbarui', 'Last updated')}: {lang === 'en' ? '18 December 2026' : UPDATED}</p>
            </div>
          </div>
          <p className="mt-4 text-sm leading-relaxed text-ink-600">{doc.intro}</p>

          <div className="mt-8 space-y-7">
            {doc.sections.map((section) => (
              <section key={section.heading}>
                <h2 className="text-base font-bold text-ink-900">{section.heading}</h2>
                {section.paragraphs?.map((paragraph, index) => (
                  <p key={index} className="mt-2 text-sm leading-relaxed text-ink-600">
                    {paragraph}
                  </p>
                ))}
                {section.bullets ? (
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-600">
                    {section.bullets.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-xs font-semibold text-ink-500">
          {links
            .filter((link) => link.kind !== kind)
            .map((link) => (
              <Link key={link.kind} to={`/legal/${link.kind}`} className="hover:text-brand-700">
                {tr(link.label, link.en)}
              </Link>
            ))}
        </div>
      </main>
    </div>
  )
}

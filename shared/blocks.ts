import type { BlockNode, SiteDocument, SiteTheme } from './types'

export const defaultTheme: SiteTheme = {
  primary: '#1d4ed8',
  secondary: '#0f172a',
  accent: '#f59e0b',
  font: 'plus-jakarta',
  radius: 16,
  mode: 'light',
}

let counter = 0
export const blockId = () =>
  `b_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

type BlockFactory = () => Omit<BlockNode, 'id'>

export const BLOCK_LIBRARY: Record<string, { label: string; labelEn: string; create: BlockFactory }> = {
  hero: {
    label: 'Hero',
    labelEn: 'Hero',
    create: () => ({
      type: 'hero',
      props: {
        eyebrow: 'Simulasi Resmi',
        title: 'Raih skor TOEFL impianmu',
        subtitle:
          'Latihan dengan format ujian sebenarnya, penilaian otomatis, dan sertifikat yang bisa diverifikasi.',
        primaryLabel: 'Lihat Paket',
        primaryHref: '#paket',
        secondaryLabel: 'Coba Gratis',
        secondaryHref: '#daftar',
        image: '',
      },
    }),
  },
  features: {
    label: 'Keunggulan',
    labelEn: 'Features',
    create: () => ({
      type: 'features',
      props: {
        title: 'Kenapa memilih kami',
        subtitle: 'Dirancang agar latihan terasa seperti ujian sesungguhnya.',
        items: [
          { title: 'Format resmi', text: 'Struktur section dan tipe soal mengikuti ujian asli.' },
          { title: 'Penilaian otomatis', text: 'Skor keluar seketika setelah ujian dikumpulkan.' },
          { title: 'Anti-cheat', text: 'Ujian berjalan layar penuh dengan pemantauan pelanggaran.' },
        ],
      },
    }),
  },
  testTypes: {
    label: 'Jenis Tes',
    labelEn: 'Test types',
    create: () => ({
      type: 'testTypes',
      props: {
        title: 'Pilih jenis simulasi',
        subtitle: 'Empat program utama dengan format dan penilaian masing-masing.',
        items: [
          { code: 'toefl_itp', title: 'TOEFL ITP', text: 'Listening, Structure, Reading — skor 310–677.' },
          { code: 'toeic_lr', title: 'TOEIC L&R', text: 'Listening & Reading — skor 10–990.' },
          { code: 'ielts_academic', title: 'IELTS Academic', text: 'Listening, Reading, Writing, Speaking — band 0–9.' },
          { code: 'marlins', title: 'Marlins Seafarers', text: '85 soal, 6 bagian — persentase 0–100 untuk pelaut.' },
        ],
      },
    }),
  },
  pricing: {
    label: 'Paket Harga',
    labelEn: 'Pricing',
    create: () => ({
      type: 'pricing',
      props: {
        title: 'Paket belajar',
        subtitle: 'Harga transparan, akses sesuai kebutuhanmu.',
        source: 'packages',
      },
    }),
  },
  stats: {
    label: 'Statistik',
    labelEn: 'Stats',
    create: () => ({
      type: 'stats',
      props: {
        items: [
          { value: '12.000+', label: 'Peserta ujian' },
          { value: '98%', label: 'Puas dengan hasil' },
          { value: '24/7', label: 'Akses kapan saja' },
        ],
      },
    }),
  },
  testimonials: {
    label: 'Testimoni',
    labelEn: 'Testimonials',
    create: () => ({
      type: 'testimonials',
      props: {
        title: 'Kata mereka',
        items: [
          { name: 'Nadia', role: 'Mahasiswa', text: 'Soalnya mirip aslinya, jadi lebih siap saat tes.' },
          { name: 'Bagas', role: 'Karyawan', text: 'Skor langsung keluar dan sertifikatnya bisa dicek online.' },
        ],
      },
    }),
  },
  faq: {
    label: 'FAQ',
    labelEn: 'FAQ',
    create: () => ({
      type: 'faq',
      props: {
        title: 'Pertanyaan umum',
        items: [
          { q: 'Apakah sertifikat bisa diverifikasi?', a: 'Ya, setiap sertifikat punya kode QR dan halaman verifikasi publik.' },
          { q: 'Berapa lama akses paket?', a: 'Sesuai paket yang dipilih, umumnya 30 hari sejak pembelian.' },
        ],
      },
    }),
  },
  cta: {
    label: 'Ajakan',
    labelEn: 'Call to action',
    create: () => ({
      type: 'cta',
      props: {
        title: 'Siap mencoba simulasi?',
        subtitle: 'Daftar sekarang dan mulai ujian pertamamu hari ini.',
        buttonLabel: 'Daftar Sekarang',
        buttonHref: '#daftar',
      },
    }),
  },
  gallery: {
    label: 'Galeri',
    labelEn: 'Gallery',
    create: () => ({
      type: 'gallery',
      props: {
        title: 'Suasana belajar',
        images: [],
      },
    }),
  },
  richText: {
    label: 'Teks',
    labelEn: 'Rich text',
    create: () => ({
      type: 'richText',
      props: {
        title: 'Tentang kami',
        body: 'Tuliskan cerita, visi, atau informasi penting tentang lembaga Anda di sini.',
      },
    }),
  },
  contact: {
    label: 'Kontak',
    labelEn: 'Contact',
    create: () => ({
      type: 'contact',
      props: {
        title: 'Hubungi kami',
        subtitle: 'Tim kami siap membantu.',
        whatsapp: '',
        email: '',
        address: '',
      },
    }),
  },
  columns: {
    label: 'Kolom',
    labelEn: 'Columns',
    create: () => ({
      type: 'columns',
      props: {},
      columns: [[], []],
    }),
  },
  footer: {
    label: 'Footer',
    labelEn: 'Footer',
    create: () => ({
      type: 'footer',
      props: {
        text: 'Semua hak dilindungi.',
        links: [],
      },
    }),
  },
}

export function createBlock(type: string): BlockNode {
  const entry = BLOCK_LIBRARY[type]
  if (!entry) throw new Error(`Block tidak dikenal: ${type}`)
  return { id: blockId(), ...entry.create() }
}

export function defaultSiteDocument(tenantName: string): SiteDocument {
  return {
    version: 1,
    theme: { ...defaultTheme },
    seo: {
      title: `${tenantName} — Simulasi TOEFL, TOEIC & IELTS`,
      description: `Latihan simulasi TOEFL ITP, TOEIC, dan IELTS Academic bersama ${tenantName}. Skor otomatis dan sertifikat terverifikasi.`,
    },
    blocks: [
      {
        id: blockId(),
        type: 'hero',
        props: {
          ...BLOCK_LIBRARY.hero.create().props,
          eyebrow: tenantName,
        },
      },
      { id: blockId(), type: 'testTypes', props: BLOCK_LIBRARY.testTypes.create().props },
      { id: blockId(), type: 'features', props: BLOCK_LIBRARY.features.create().props },
      { id: blockId(), type: 'pricing', props: BLOCK_LIBRARY.pricing.create().props },
      { id: blockId(), type: 'faq', props: BLOCK_LIBRARY.faq.create().props },
      { id: blockId(), type: 'cta', props: BLOCK_LIBRARY.cta.create().props },
      { id: blockId(), type: 'footer', props: BLOCK_LIBRARY.footer.create().props },
    ],
  }
}

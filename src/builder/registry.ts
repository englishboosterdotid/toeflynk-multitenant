import type { FieldDef } from './types'

export interface BlockMeta {
  label: { id: string; en: string }
  group: 'basic' | 'content' | 'conversion'
  fields: FieldDef[]
  supportsColumns?: boolean
}

const text = (key: string, label: string): FieldDef => ({ key, label, type: 'text' })
const area = (key: string, label: string): FieldDef => ({ key, label, type: 'textarea' })
const color = (key: string, label: string): FieldDef => ({ key, label, type: 'color' })

export const registry: Record<string, BlockMeta> = {
  hero: {
    label: { id: 'Hero', en: 'Hero' },
    group: 'basic',
    fields: [
      text('eyebrow', 'Label kecil'),
      text('title', 'Judul'),
      area('subtitle', 'Subjudul'),
      text('primaryLabel', 'Tombol utama'),
      text('primaryHref', 'Tautan tombol utama'),
      text('secondaryLabel', 'Tombol kedua'),
      text('secondaryHref', 'Tautan tombol kedua'),
      { key: 'image', label: 'Gambar', type: 'image' },
    ],
  },
  features: {
    label: { id: 'Keunggulan', en: 'Features' },
    group: 'content',
    fields: [
      text('title', 'Judul'),
      area('subtitle', 'Subjudul'),
      {
        key: 'items',
        label: 'Daftar keunggulan',
        type: 'list',
        itemFields: [text('title', 'Judul'), area('text', 'Deskripsi')],
      },
    ],
  },
  testTypes: {
    label: { id: 'Jenis Tes', en: 'Test types' },
    group: 'content',
    fields: [
      text('title', 'Judul'),
      area('subtitle', 'Subjudul'),
      {
        key: 'items',
        label: 'Daftar tes',
        type: 'list',
        itemFields: [text('title', 'Nama'), area('text', 'Deskripsi'), text('code', 'Kode')],
      },
    ],
  },
  pricing: {
    label: { id: 'Paket Harga', en: 'Pricing' },
    group: 'conversion',
    fields: [text('title', 'Judul'), area('subtitle', 'Subjudul')],
  },
  stats: {
    label: { id: 'Statistik', en: 'Stats' },
    group: 'content',
    fields: [
      {
        key: 'items',
        label: 'Angka',
        type: 'list',
        itemFields: [text('value', 'Nilai'), text('label', 'Keterangan')],
      },
    ],
  },
  testimonials: {
    label: { id: 'Testimoni', en: 'Testimonials' },
    group: 'content',
    fields: [
      text('title', 'Judul'),
      {
        key: 'items',
        label: 'Testimoni',
        type: 'list',
        itemFields: [text('name', 'Nama'), text('role', 'Peran'), area('text', 'Isi')],
      },
    ],
  },
  faq: {
    label: { id: 'FAQ', en: 'FAQ' },
    group: 'content',
    fields: [
      text('title', 'Judul'),
      {
        key: 'items',
        label: 'Pertanyaan',
        type: 'list',
        itemFields: [text('q', 'Pertanyaan'), area('a', 'Jawaban')],
      },
    ],
  },
  cta: {
    label: { id: 'Ajakan', en: 'Call to action' },
    group: 'conversion',
    fields: [
      text('title', 'Judul'),
      area('subtitle', 'Subjudul'),
      text('buttonLabel', 'Label tombol'),
      text('buttonHref', 'Tautan tombol'),
    ],
  },
  gallery: {
    label: { id: 'Galeri', en: 'Gallery' },
    group: 'content',
    fields: [text('title', 'Judul'), { key: 'images', label: 'Gambar', type: 'imageList' }],
  },
  richText: {
    label: { id: 'Teks', en: 'Rich text' },
    group: 'content',
    fields: [text('title', 'Judul'), area('body', 'Isi')],
  },
  contact: {
    label: { id: 'Kontak', en: 'Contact' },
    group: 'conversion',
    fields: [
      text('title', 'Judul'),
      area('subtitle', 'Subjudul'),
      text('whatsapp', 'WhatsApp'),
      text('email', 'Email'),
      text('address', 'Alamat'),
    ],
  },
  footer: {
    label: { id: 'Footer', en: 'Footer' },
    group: 'basic',
    fields: [text('text', 'Teks hak cipta')],
  },
  columns: {
    label: { id: 'Kolom', en: 'Columns' },
    group: 'basic',
    supportsColumns: true,
    fields: [],
  },
}

export const blockGroups: { id: BlockMeta['group']; label: { id: string; en: string } }[] = [
  { id: 'basic', label: { id: 'Dasar', en: 'Basic' } },
  { id: 'content', label: { id: 'Konten', en: 'Content' } },
  { id: 'conversion', label: { id: 'Konversi', en: 'Conversion' } },
]

export const styleFields: FieldDef[] = [
  color('background', 'Latar'),
  color('textColor', 'Warna teks'),
  { key: 'paddingY', label: 'Jarak atas-bawah', type: 'number', min: 0, max: 200 },
  {
    key: 'align',
    label: 'Perataan',
    type: 'select',
    options: [
      { value: 'left', label: 'Kiri' },
      { value: 'center', label: 'Tengah' },
      { value: 'right', label: 'Kanan' },
    ],
  },
]

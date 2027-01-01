export const RESERVED_SLUGS = new Set([
  'api',
  'app',
  'admin',
  'super',
  'v',
  'verify',
  'uploads',
  'assets',
  'static',
  'login',
  'register',
  'daftar',
  'masuk',
  'dashboard',
  'builder',
  'www',
  'mail',
  'support',
  'help',
  'blog',
  'pricing',
  'harga',
  'robots',
  'sitemap',
  'favicon',
])

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/

export function validateSlug(slug: string): string | null {
  if (RESERVED_SLUGS.has(slug)) return 'Slug ini tidak tersedia, pilih yang lain.'
  if (!SLUG_RE.test(slug)) return 'Slug harus 3–30 karakter, huruf kecil, angka, atau tanda hubung.'
  return null
}

export const EXAM_TYPES = ['toefl_itp', 'toeic_lr', 'ielts_academic', 'marlins'] as const

export const SKILLS = [
  'listening',
  'structure',
  'reading',
  'writing',
  'speaking',
  'grammar',
  'vocabulary',
  'pronunciation',
  'numbers',
] as const

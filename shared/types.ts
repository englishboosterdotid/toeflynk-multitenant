export type ExamType = 'toefl_itp' | 'toeic_lr' | 'ielts_academic' | 'marlins'

export type SectionKind =
  | 'listening'
  | 'structure'
  | 'reading'
  | 'writing'
  | 'speaking'
  | 'grammar'
  | 'vocabulary'
  | 'pronunciation'
  | 'numbers'

export type QuestionType =
  | 'mc'
  | 'multi'
  | 'essay'
  | 'speaking'
  | 'matching'
  | 'cloze'
  | 'ordering'

/** Data tambahan per tipe soal (mis. kolom kanan untuk soal menjodohkan). */
export interface QuestionExtra {
  right?: Option[]
  /** Soal listening: teks yang diucapkan audio. */
  transcript?: string
  /** Soal listening: pertanyaan di layar setelah audio diputar. */
  prompt?: string
  [key: string]: unknown
}

export type ViolationType =
  | 'fullscreen_exit'
  | 'tab_blur'
  | 'copy_attempt'
  | 'paste_attempt'
  | 'context_menu'
  | 'devtools_shortcut'
  | 'print_shortcut'
  | 'audio_replay'
  | 'back_navigation'
  | 'network_offline'
  | 'multiple_sessions'
  | 'ip_change'
  | 'fast_answers'
  | 'suspicious_pattern'

export type ViolationSeverity = 'minor' | 'major'

export type AttemptStatus =
  | 'in_progress'
  | 'submitted'
  | 'graded'
  | 'expired'
  | 'invalidated'

export type OrderStatus =
  | 'pending'
  | 'paid'
  | 'fulfilled'
  | 'expired'
  | 'failed'
  | 'refunded'

export type PayoutStatus = 'pending' | 'approved' | 'rejected' | 'paid'

export type TenantRole = 'owner' | 'staff' | 'student'

export interface Option {
  key: string
  text: string
}

export interface BrandConfig {
  primary: string
  secondary: string
  accent: string
  font: 'plus-jakarta' | 'inter' | 'manrope'
  radius: number
  mode: 'light' | 'dark'
  heroImage?: string
  tagline?: string
  whatsapp?: string
  instagram?: string
  address?: string
}

export interface BlockStyle {
  background?: string
  textColor?: string
  paddingY?: number
  align?: 'left' | 'center' | 'right'
  maxWidth?: number
}

export interface BlockNode {
  id: string
  type: string
  props: Record<string, any>
  style?: BlockStyle
  columns?: BlockNode[][]
}

export interface SiteTheme {
  primary: string
  secondary: string
  accent: string
  font: 'plus-jakarta' | 'inter' | 'manrope'
  radius: number
  mode: 'light' | 'dark'
}

export interface SiteDocument {
  version: number
  theme: SiteTheme
  blocks: BlockNode[]
  seo: {
    title: string
    description: string
    ogImage?: string
  }
}

export interface ScorePart {
  partKey: string
  raw: number
  maxRaw: number
  score: number
  label?: string
}

export interface ScoreResult {
  parts: ScorePart[]
  total: number | null
  band: number | null
  label: string
  needsManualGrading: boolean
}

export const EXAM_TYPE_LABEL: Record<ExamType, string> = {
  toefl_itp: 'TOEFL ITP',
  toeic_lr: 'TOEIC Listening & Reading',
  ielts_academic: 'IELTS Academic',
  marlins: 'Marlins (Seafarers)',
}

export const SECTION_KIND_LABEL: Record<SectionKind, string> = {
  listening: 'Listening',
  structure: 'Structure & Written Expression',
  reading: 'Reading Comprehension',
  writing: 'Writing',
  speaking: 'Speaking',
  grammar: 'Grammar',
  vocabulary: 'Vocabulary',
  pronunciation: 'Sounds & Pronunciation',
  numbers: 'Time & Numbers',
}

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  mc: 'Pilihan ganda',
  multi: 'Multi jawaban',
  essay: 'Esai',
  speaking: 'Speaking',
  matching: 'Menjodohkan',
  cloze: 'Rumpang (cloze)',
  ordering: 'Urutan',
}

export const VIOLATION_LABEL: Record<ViolationType, { id: string; en: string; severity: ViolationSeverity }> = {
  fullscreen_exit: { id: 'Keluar dari mode layar penuh', en: 'Exited fullscreen mode', severity: 'major' },
  tab_blur: { id: 'Berpindah tab atau jendela', en: 'Switched tab or window', severity: 'major' },
  copy_attempt: { id: 'Mencoba menyalin teks', en: 'Attempted to copy text', severity: 'minor' },
  paste_attempt: { id: 'Mencoba menempel teks', en: 'Attempted to paste text', severity: 'minor' },
  context_menu: { id: 'Membuka klik kanan', en: 'Opened context menu', severity: 'minor' },
  devtools_shortcut: { id: 'Pintasan developer tools', en: 'Developer tools shortcut', severity: 'major' },
  print_shortcut: { id: 'Pintasan cetak', en: 'Print shortcut', severity: 'minor' },
  audio_replay: { id: 'Memutar ulang audio', en: 'Replayed audio', severity: 'major' },
  back_navigation: { id: 'Navigasi mundur antar soal', en: 'Navigated back between questions', severity: 'minor' },
  network_offline: { id: 'Koneksi terputus', en: 'Connection lost', severity: 'minor' },
  multiple_sessions: { id: 'Ujian dibuka di sesi lain', en: 'Exam opened in another session', severity: 'major' },
  ip_change: { id: 'Perubahan alamat IP', en: 'IP address changed', severity: 'major' },
  fast_answers: { id: 'Pola jawaban terlalu cepat', en: 'Unusually fast answering pattern', severity: 'major' },
  suspicious_pattern: { id: 'Pola pengerjaan mencurigakan', en: 'Suspicious answering pattern', severity: 'major' },
}

export function isMajorViolation(type: string): boolean {
  const row = VIOLATION_LABEL[type as ViolationType]
  return row ? row.severity === 'major' : false
}

/* ------------------------------------------------------------------ */
/* Kebijakan anti-cheat per ujian                                      */
/* ------------------------------------------------------------------ */

export interface ExamSettings {
  /** Jumlah pelanggaran major sebelum attempt ditandai & dikumpulkan otomatis. */
  maxViolations?: number
  blockCopy?: boolean
  blockPaste?: boolean
  blockContextMenu?: boolean
  /** Batas peserta bersamaan untuk ujian ini (0/kosong = tanpa batas). */
  maxConcurrent?: number
  /** Nilai minimal lulus (KKM) pada skala skor utama ujian. */
  passingScore?: number
  /** Tampilkan ajakan mengulang saat nilai di bawah KKM (selama kuota tersisa). */
  autoRetake?: boolean
  /** Kunci attempt ke perangkat pertama yang dipakai peserta. */
  lockDevice?: boolean
}

export interface ExamPolicy {
  maxViolations: number
  blockCopy: boolean
  blockPaste: boolean
  blockContextMenu: boolean
  maxConcurrent: number
  passingScore: number
  autoRetake: boolean
  lockDevice: boolean
}

export const DEFAULT_EXAM_POLICY: ExamPolicy = {
  maxViolations: 5,
  blockCopy: true,
  blockPaste: true,
  blockContextMenu: true,
  maxConcurrent: 0,
  passingScore: 0,
  autoRetake: false,
  lockDevice: false,
}

/**
 * Gabungkan kebijakan ujian dengan fallback template. `maxViolations` ujian
 * menang atas template; sakelar blokir default aktif.
 */
export function resolveExamPolicy(
  examSettings?: ExamSettings | null,
  templateSettings?: { maxViolations?: number } | null,
): ExamPolicy {
  const raw = examSettings ?? {}
  const threshold = raw.maxViolations ?? templateSettings?.maxViolations ?? DEFAULT_EXAM_POLICY.maxViolations
  const numeric = Number(threshold)
  const clamped = Number.isFinite(numeric)
    ? Math.min(20, Math.max(1, Math.round(numeric)))
    : DEFAULT_EXAM_POLICY.maxViolations
  const concurrent = Number(raw.maxConcurrent ?? 0)
  const passing = Number(raw.passingScore ?? 0)
  return {
    maxViolations: clamped,
    blockCopy: raw.blockCopy ?? DEFAULT_EXAM_POLICY.blockCopy,
    blockPaste: raw.blockPaste ?? DEFAULT_EXAM_POLICY.blockPaste,
    blockContextMenu: raw.blockContextMenu ?? DEFAULT_EXAM_POLICY.blockContextMenu,
    maxConcurrent: Number.isFinite(concurrent) ? Math.min(10_000, Math.max(0, Math.round(concurrent))) : 0,
    passingScore: Number.isFinite(passing) ? Math.min(1000, Math.max(0, Math.round(passing))) : 0,
    autoRetake: raw.autoRetake ?? DEFAULT_EXAM_POLICY.autoRetake,
    lockDevice: raw.lockDevice ?? DEFAULT_EXAM_POLICY.lockDevice,
  }
}

/** Nilai skor utama ujian: TOEFL/TOEIC memakai totalScore, IELTS memakai band (skala 10x). */
export function mainScore(attempt: { totalScore: number | null; band: number | null }, examType: string) {
  return examType === 'ielts_academic' ? (attempt.band ?? attempt.totalScore) : (attempt.totalScore ?? attempt.band)
}

/** Apakah hasil attempt berada di bawah KKM (passingScore). */
export function isBelowPassing(
  attempt: { totalScore: number | null; band: number | null },
  examType: string,
  passingScore: number | null | undefined,
): boolean {
  if (!passingScore || passingScore <= 0) return false
  const score = mainScore(attempt, examType)
  if (score == null || !Number.isFinite(score)) return false
  return score < passingScore
}

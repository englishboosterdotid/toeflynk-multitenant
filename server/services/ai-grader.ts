/**
 * Penilaian esai berbantuan AI (Tahap A).
 *
 * Adapter provider: `openai-compatible` (OpenAI, OpenRouter, Groq, vLLM, Ollama
 * mode /v1, dsb.), `anthropic`, dan `gemini`. Semua adapter memakai `fetch`
 * global yang bisa di-inject untuk pengujian.
 *
 * Saran AI bersifat bantuan: endpoint hanya mengembalikan band + alasan, dan
 * guru tetap yang menyimpan nilai akhir lewat endpoint grade yang sudah ada.
 * Tidak ada data pribadi peserta yang dikirim — hanya stem soal, pedoman
 * penilaian, dan teks jawaban.
 */

export type AiProviderName = 'openai-compatible' | 'anthropic' | 'gemini' | 'ollama'
export type AiProviderSetting = AiProviderName | 'off'
export type EssayLanguage = 'id' | 'en'

export interface AiConfig {
  provider: AiProviderSetting
  apiKey: string
  model: string
  baseUrl: string
}

export interface EssayGradeInput {
  stem: string
  /** Panduan penilaian / pembahasan soal, bila ada. */
  instructions?: string | null
  /** Kriteria tambahan (mis. skor per kriteria yang sudah tersimpan). */
  rubric?: Record<string, number> | null
  answer: string
  language?: EssayLanguage
}

export interface EssaySuggestion {
  band: number
  rationale: string
  provider: AiProviderName
  model: string
}

export type AiGraderErrorCode = 'not_configured' | 'provider_error' | 'invalid_response'

export class AiGraderError extends Error {
  code: AiGraderErrorCode

  constructor(code: AiGraderErrorCode, message: string) {
    super(message)
    this.name = 'AiGraderError'
    this.code = code
  }
}

export const MAX_ANSWER_CHARS = 8000
const REQUEST_TIMEOUT_MS = 30_000
const RATIONALE_MAX_CHARS = 2000

const DEFAULT_MODEL: Record<AiProviderName, string> = {
  'openai-compatible': 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  gemini: 'gemini-2.0-flash',
  ollama: 'llama3.1',
}

const DEFAULT_BASE_URL: Record<AiProviderName, string> = {
  'openai-compatible': 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
  ollama: 'http://localhost:11434',
}

function normalizeProvider(raw: string, hasKey: boolean): AiProviderSetting {
  const value = raw.trim().toLowerCase()
  if (value === 'off' || value === 'none' || value === 'disabled') return 'off'
  if (value === 'openai' || value === 'openai-compatible' || value === 'openai_compatible') {
    return 'openai-compatible'
  }
  if (value === 'anthropic' || value === 'claude') return 'anthropic'
  if (value === 'gemini' || value === 'google') return 'gemini'
  if (value === 'ollama') return 'ollama'
  // Tanpa AI_PROVIDER, keberadaan API key dianggap memilih openai-compatible.
  if (!value) return hasKey ? 'openai-compatible' : 'off'
  return 'off'
}

/** Baca konfigurasi AI dari environment saat dipanggil (bukan saat import). */
export function readAiConfig(env: Record<string, string | undefined> = process.env): AiConfig {
  const apiKey = (env.AI_API_KEY ?? '').trim()
  const provider = normalizeProvider(env.AI_PROVIDER ?? '', Boolean(apiKey))
  if (provider === 'off') {
    return { provider: 'off', apiKey, model: '', baseUrl: '' }
  }
  const baseUrl = (env.AI_BASE_URL?.trim() || DEFAULT_BASE_URL[provider]).replace(/\/+$/, '')
  const model = env.AI_MODEL?.trim() || DEFAULT_MODEL[provider]
  return { provider, apiKey, model, baseUrl }
}

export function isAiConfigured(config: AiConfig): config is AiConfig & { provider: AiProviderName } {
  // Ollama lokal tidak butuh API key; provider lain wajib punya key.
  return config.provider !== 'off' && (config.provider === 'ollama' || config.apiKey.length > 0)
}

export function aiConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return isAiConfigured(readAiConfig(env))
}

export function aiErrorMessage(code: AiGraderErrorCode, language: EssayLanguage = 'id'): string {
  const id: Record<AiGraderErrorCode, string> = {
    not_configured: 'Penilaian AI belum dikonfigurasi. Isi AI_PROVIDER, AI_API_KEY, dan AI_MODEL di server.',
    provider_error: 'Layanan AI tidak dapat dihubungi atau mengembalikan error. Coba lagi atau nilai manual.',
    invalid_response: 'Respons AI tidak valid. Coba lagi atau nilai manual.',
  }
  const en: Record<AiGraderErrorCode, string> = {
    not_configured: 'AI grading is not configured. Set AI_PROVIDER, AI_API_KEY, and AI_MODEL on the server.',
    provider_error: 'The AI provider could not be reached or returned an error. Try again or grade manually.',
    invalid_response: 'The AI response was invalid. Try again or grade manually.',
  }
  return (language === 'en' ? en : id)[code]
}

const SYSTEM_PROMPT_ID = [
  'Anda adalah penilai ahli TOEFL Writing/Speaking yang berpengalaman dan konsisten.',
  'Nilai jawaban peserta pada skala band 0-9 (boleh kelipatan 0,5) berdasarkan:',
  '- kualitas pengembangan ide dan relevansi terhadap pertanyaan,',
  '- organisasi dan koherensi,',
  '- kosakata dan variasi struktur kalimat,',
  '- tata bahasa, ejaan, dan tanda baca.',
  'Kembalikan HANYA objek JSON valid dengan format: {"band": <angka 0-9>, "rationale": "<alasan singkat 1-3 kalimat>"}',
  'Tulis rationale dalam bahasa Indonesia. Jangan menyalin jawaban peserta secara utuh.',
].join('\n')

const SYSTEM_PROMPT_EN = [
  'You are an experienced, consistent TOEFL Writing/Speaking rater.',
  'Score the response on a band scale of 0-9 (0.5 increments allowed) based on:',
  '- idea development and relevance to the prompt,',
  '- organization and coherence,',
  '- vocabulary and sentence variety,',
  '- grammar, spelling, and punctuation.',
  'Return ONLY a valid JSON object in the form: {"band": <number 0-9>, "rationale": "<short 1-3 sentence reason>"}',
  'Write the rationale in English. Do not quote the full response verbatim.',
].join('\n')

export function buildEssayPrompt(input: EssayGradeInput): { system: string; user: string } {
  const language = input.language ?? 'id'
  const system = language === 'en' ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_ID
  const answer = input.answer.length > MAX_ANSWER_CHARS ? `${input.answer.slice(0, MAX_ANSWER_CHARS)}\n[truncated]` : input.answer
  const labels =
    language === 'en'
      ? { question: 'Question', guidance: 'Scoring guidance / key (if any)', criteria: 'Additional criteria (if any)', answer: 'Student response' }
      : { question: 'Pertanyaan', guidance: 'Panduan penilaian / kunci (jika ada)', criteria: 'Kriteria tambahan (jika ada)', answer: 'Jawaban peserta' }

  const parts: string[] = [
    `${labels.question}:\n${input.stem.trim()}`,
    `${labels.guidance}:\n${input.instructions?.trim() || '-'}`,
  ]
  if (input.rubric && Object.keys(input.rubric).length) {
    parts.push(`${labels.criteria}:\n${JSON.stringify(input.rubric)}`)
  }
  parts.push(`Band maksimum: 9`)
  parts.push(`${labels.answer}:\n"""\n${answer.trim()}\n"""`)
  return { system, user: parts.join('\n\n') }
}

/** Ambil objek JSON dari teks model (toleran terhadap code fence / teks pembuka). */
function extractJsonObject(raw: string): Record<string, any> | null {
  const cleaned = raw.replace(/```(?:json)?/gi, '').trim()
  const tryParse = (text: string): Record<string, any> | null => {
    try {
      const parsed = JSON.parse(text)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
    } catch {
      return null
    }
  }
  const direct = tryParse(cleaned)
  if (direct) return direct
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  return tryParse(cleaned.slice(start, end + 1))
}

export function parseSuggestion(raw: string): { band: number; rationale: string } {
  const obj = extractJsonObject(raw)
  if (!obj) throw new AiGraderError('invalid_response', 'Respons AI bukan JSON yang valid')

  const rawBand = obj.band ?? obj.score ?? obj.suggestedBand ?? obj.suggested_band
  const bandNum = typeof rawBand === 'string' ? Number(rawBand.replace(',', '.')) : rawBand
  if (typeof bandNum !== 'number' || !Number.isFinite(bandNum)) {
    throw new AiGraderError('invalid_response', 'Respons AI tidak memuat band yang valid')
  }
  // Clamp 0..9 lalu bulatkan ke kelipatan 0.5 agar cocok dengan input form.
  const clamped = Math.min(9, Math.max(0, bandNum))
  const band = Math.round(clamped * 2) / 2

  const rawRationale = obj.rationale ?? obj.reason ?? obj.explanation ?? obj.alasan ?? ''
  const rationale = String(rawRationale).trim().slice(0, RATIONALE_MAX_CHARS)
  if (!rationale) throw new AiGraderError('invalid_response', 'Respons AI tidak memuat alasan')

  return { band, rationale }
}

interface ProviderRequest {
  url: string
  headers: Record<string, string>
  body: Record<string, any>
}

function buildProviderRequest(
  provider: AiProviderName,
  config: AiConfig,
  prompt: { system: string; user: string },
): ProviderRequest {
  if (provider === 'openai-compatible') {
    return {
      url: `${config.baseUrl}/chat/completions`,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.apiKey}`,
      },
      body: {
        model: config.model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
      },
    }
  }

  if (provider === 'anthropic') {
    return {
      url: `${config.baseUrl}/v1/messages`,
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: {
        model: config.model,
        max_tokens: 600,
        temperature: 0.2,
        system: prompt.system,
        messages: [{ role: 'user', content: prompt.user }],
      },
    }
  }

  if (provider === 'ollama') {
    // API native Ollama: /api/chat. Terima base URL dengan atau tanpa akhiran /v1.
    const base = config.baseUrl.replace(/\/v1$/, '')
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`
    return {
      url: `${base}/api/chat`,
      headers,
      body: {
        model: config.model,
        stream: false,
        format: 'json',
        options: { temperature: 0.2 },
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
      },
    }
  }

  return {
    url: `${config.baseUrl}/v1beta/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`,
    headers: { 'content-type': 'application/json' },
    body: {
      contents: [{ role: 'user', parts: [{ text: `${prompt.system}\n\n${prompt.user}` }] }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
    },
  }
}

export function extractProviderText(provider: AiProviderName, data: any): string {
  if (provider === 'openai-compatible') {
    const content = data?.choices?.[0]?.message?.content
    if (typeof content === 'string') return content
    if (Array.isArray(content)) {
      return content.map((part: any) => (typeof part?.text === 'string' ? part.text : '')).join('')
    }
    return ''
  }
  if (provider === 'anthropic') {
    const blocks = Array.isArray(data?.content) ? data.content : []
    return blocks
      .filter((block: any) => block?.type === 'text' && typeof block.text === 'string')
      .map((block: any) => block.text)
      .join('\n')
  }
  if (provider === 'ollama') {
    const content = data?.message?.content
    return typeof content === 'string' ? content : ''
  }
  const parts = data?.candidates?.[0]?.content?.parts
  if (!Array.isArray(parts)) return ''
  return parts.map((part: any) => (typeof part?.text === 'string' ? part.text : '')).join('')
}

export async function gradeWithProvider(
  input: EssayGradeInput,
  config: AiConfig,
  fetcher: typeof fetch = fetch,
): Promise<EssaySuggestion> {
  if (!isAiConfigured(config)) {
    throw new AiGraderError('not_configured', aiErrorMessage('not_configured', input.language))
  }
  const provider = config.provider
  const prompt = buildEssayPrompt(input)
  const request = buildProviderRequest(provider, config, prompt)

  let res: Response
  try {
    res = await fetcher(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error: any) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError'
    throw new AiGraderError(
      'provider_error',
      timedOut ? `${aiErrorMessage('provider_error', input.language)} (timeout)` : aiErrorMessage('provider_error', input.language),
    )
  }

  if (!res.ok) {
    let detail = ''
    try {
      detail = (await res.text()).slice(0, 200)
    } catch {
      /* abaikan */
    }
    throw new AiGraderError(
      'provider_error',
      `${aiErrorMessage('provider_error', input.language)} (HTTP ${res.status}${detail ? `: ${detail}` : ''})`,
    )
  }

  let data: any
  try {
    data = await res.json()
  } catch {
    throw new AiGraderError('invalid_response', aiErrorMessage('invalid_response', input.language))
  }

  const text = extractProviderText(provider, data)
  if (!text.trim()) {
    throw new AiGraderError('invalid_response', aiErrorMessage('invalid_response', input.language))
  }

  let parsed: { band: number; rationale: string }
  try {
    parsed = parseSuggestion(text)
  } catch (error) {
    if (error instanceof AiGraderError) {
      throw new AiGraderError('invalid_response', aiErrorMessage('invalid_response', input.language))
    }
    throw error
  }

  return { ...parsed, provider, model: config.model }
}

/** Titik masuk tunggal: baca env (kecuali dioverride) lalu panggil provider. */
export async function gradeEssay(
  input: EssayGradeInput,
  options: { config?: AiConfig; fetcher?: typeof fetch } = {},
): Promise<EssaySuggestion> {
  const config = options.config ?? readAiConfig()
  return gradeWithProvider(input, config, options.fetcher)
}

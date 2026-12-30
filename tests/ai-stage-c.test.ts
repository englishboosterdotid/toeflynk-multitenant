import { describe, expect, test } from 'bun:test'
import { readAiConfig, isAiConfigured, gradeWithProvider, extractProviderText, type AiConfig } from '../server/services/ai-grader'
import { normalizeAiSettingsInput, resolveConfig, tenantConfigFromRow } from '../server/services/ai-settings'
import { compareAiVsTeacher, type AiCompareRow } from '../server/services/ai-compare'

const jsonResponse = (body: any, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const input = { stem: 'Describe your hometown.', answer: 'My hometown is small but beautiful.', language: 'id' as const }

describe('adapter Ollama', () => {
  test('konfigurasi default tanpa API key tetap dianggap aktif', () => {
    const cfg = readAiConfig({ AI_PROVIDER: 'ollama' })
    expect(cfg).toEqual({
      provider: 'ollama',
      apiKey: '',
      model: 'llama3.1',
      baseUrl: 'http://localhost:11434',
    })
    expect(isAiConfigured(cfg)).toBe(true)
  })

  test('model & base URL kustom', () => {
    const cfg = readAiConfig({ AI_PROVIDER: 'ollama', AI_MODEL: 'qwen2.5:7b', AI_BASE_URL: 'http://10.0.0.5:11434/' })
    expect(cfg).toMatchObject({ provider: 'ollama', model: 'qwen2.5:7b', baseUrl: 'http://10.0.0.5:11434' })
  })

  test('request native /api/chat dan parsing message.content', async () => {
    let seen: { url: string; init: RequestInit } | null = null
    const fetcher = (async (url: any, init: any) => {
      seen = { url: String(url), init }
      return jsonResponse({ message: { role: 'assistant', content: '{"band": 8.5, "rationale": "Sangat baik."}' } })
    }) as unknown as typeof fetch

    const cfg: AiConfig = { provider: 'ollama', apiKey: '', model: 'llama3.1', baseUrl: 'http://localhost:11434' }
    const result = await gradeWithProvider(input, cfg, fetcher)

    expect(result).toEqual({ band: 8.5, rationale: 'Sangat baik.', provider: 'ollama', model: 'llama3.1' })
    expect(seen!.url).toBe('http://localhost:11434/api/chat')
    const headers = seen!.init.headers as Record<string, string>
    expect(headers.authorization).toBeUndefined()
    const body = JSON.parse(String(seen!.init.body))
    expect(body.model).toBe('llama3.1')
    expect(body.stream).toBe(false)
    expect(body.format).toBe('json')
    expect(body.messages[0].role).toBe('system')
    expect(body.messages[1].content).toContain('My hometown is small but beautiful.')
  })

  test('base URL berakhiran /v1 tetap diarahkan ke API native; key opsional jadi Bearer', async () => {
    let seen: { url: string; init: RequestInit } | null = null
    const fetcher = (async (url: any, init: any) => {
      seen = { url: String(url), init }
      return jsonResponse({ message: { content: '{"band": 6, "rationale": "Cukup."}' } })
    }) as unknown as typeof fetch

    const cfg: AiConfig = { provider: 'ollama', apiKey: 'ollama-key', model: 'm', baseUrl: 'http://localhost:11434/v1' }
    const result = await gradeWithProvider(input, cfg, fetcher)
    expect(result.band).toBe(6)
    expect(seen!.url).toBe('http://localhost:11434/api/chat')
    expect((seen!.init.headers as Record<string, string>).authorization).toBe('Bearer ollama-key')
  })

  test('extractProviderText aman untuk respons aneh', () => {
    expect(extractProviderText('ollama', {})).toBe('')
    expect(extractProviderText('ollama', { message: { content: 'ok' } })).toBe('ok')
  })
})

describe('pengaturan BYOK untuk Ollama', () => {
  test('Ollama tanpa API key diterima dan dipakai sebagai konfigurasi tenant', () => {
    const out = normalizeAiSettingsInput({ provider: 'ollama', apiKey: '', model: '', baseUrl: 'http://localhost:11434' })
    expect(out).toMatchObject({ provider: 'ollama', apiKey: '', model: null, baseUrl: 'http://localhost:11434', autoGrade: false })
    const cfg = tenantConfigFromRow({ provider: 'ollama', apiKey: '', model: null, baseUrl: null })!
    expect(cfg).toMatchObject({ provider: 'ollama', model: 'llama3.1', baseUrl: 'http://localhost:11434' })
    const resolved = resolveConfig(cfg, { AI_PROVIDER: 'openai-compatible', AI_API_KEY: 'env-key' })
    expect(resolved.source).toBe('tenant')
    expect(resolved.config.provider).toBe('ollama')
  })

  test('autoGrade dinormalisasi boolean', () => {
    expect(normalizeAiSettingsInput({ provider: 'inherit', autoGrade: true }).autoGrade).toBe(true)
    expect(normalizeAiSettingsInput({ provider: 'inherit' }).autoGrade).toBe(false)
  })
})

describe('compareAiVsTeacher', () => {
  const row = (over: Partial<AiCompareRow>): AiCompareRow => ({
    attemptId: 'att_1',
    itemId: 'item_1',
    aiBand: 7,
    source: 'suggestion',
    provider: 'openai-compatible',
    model: 'm',
    teacherBand: 7,
    gradedBy: 'usr_teacher',
    ...over,
  })

  test('daftar kosong menghasilkan statistik null', () => {
    const result = compareAiVsTeacher([])
    expect(result).toMatchObject({
      totalSuggestions: 0,
      compared: 0,
      pendingTeacher: 0,
      autoGraded: 0,
      meanAbsDiff: null,
      withinHalfBandRate: null,
      withinOneBandRate: null,
      exactRate: null,
    })
    expect(result.items).toEqual([])
  })

  test('menghitung selisih, kesesuaian, dan mengurutkan selisih terbesar', () => {
    const result = compareAiVsTeacher([
      row({ attemptId: 'att_1', itemId: 'item_1', aiBand: 7, teacherBand: 7 }),
      row({ attemptId: 'att_1', itemId: 'item_2', aiBand: 8, teacherBand: 7.5 }),
      row({ attemptId: 'att_2', itemId: 'item_1', aiBand: 5, teacherBand: 6.5 }),
      row({ attemptId: 'att_2', itemId: 'item_2', aiBand: 6, teacherBand: null, source: 'auto', gradedBy: 'ai' }),
    ])
    expect(result.totalSuggestions).toBe(4)
    expect(result.compared).toBe(3)
    expect(result.autoGraded).toBe(1)
    expect(result.pendingTeacher).toBe(0)
    // |0| + |0.5| + |1.5| = 2 / 3
    expect(result.meanAbsDiff).toBe(0.67)
    expect(result.withinHalfBand).toBe(2)
    expect(result.withinHalfBandRate).toBe(0.667)
    expect(result.withinOneBand).toBe(2)
    expect(result.withinOneBandRate).toBe(0.667)
    expect(result.exact).toBe(1)
    expect(result.exactRate).toBe(0.333)
    expect(result.items[0]).toMatchObject({ attemptId: 'att_2', itemId: 'item_1', diff: -1.5, absDiff: 1.5 })
  })

  test('saran terbaru per butir dipakai; jawaban dinilai AI bukan pembanding guru', () => {
    const result = compareAiVsTeacher([
      row({ aiBand: 4, teacherBand: 7 }),
      row({ aiBand: 6.5, teacherBand: 7 }),
      row({ attemptId: 'att_2', aiBand: 8, teacherBand: null, source: 'auto', gradedBy: 'ai' }),
      row({ attemptId: 'att_3', aiBand: 7, teacherBand: null, gradedBy: null }),
    ])
    expect(result.totalSuggestions).toBe(3)
    expect(result.compared).toBe(1)
    expect(result.autoGraded).toBe(1)
    expect(result.pendingTeacher).toBe(1)
    expect(result.meanAbsDiff).toBe(0.5)
    expect(result.withinHalfBandRate).toBe(1)
    const latest = result.items.find((i) => i.attemptId === 'att_1')!
    expect(latest.aiBand).toBe(6.5)
    expect(latest.teacherBand).toBe(7)
  })
})

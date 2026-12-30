import { describe, expect, test } from 'bun:test'
import {
  AiGraderError,
  MAX_ANSWER_CHARS,
  aiConfigured,
  aiErrorMessage,
  buildEssayPrompt,
  extractProviderText,
  gradeEssay,
  gradeWithProvider,
  isAiConfigured,
  parseSuggestion,
  readAiConfig,
  type AiConfig,
} from '../server/services/ai-grader'

const jsonResponse = (body: any, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('readAiConfig', () => {
  test('tanpa env berarti nonaktif', () => {
    const cfg = readAiConfig({})
    expect(cfg.provider).toBe('off')
    expect(aiConfigured(cfg)).toBe(false)
    expect(aiConfigured({})).toBe(false)
  })

  test('API key tanpa AI_PROVIDER memakai openai-compatible + default', () => {
    const cfg = readAiConfig({ AI_API_KEY: 'sk-test' })
    expect(cfg).toEqual({
      provider: 'openai-compatible',
      apiKey: 'sk-test',
      model: 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
    })
    expect(isAiConfigured(cfg)).toBe(true)
  })

  test('anthropic & gemini memakai default masing-masing', () => {
    expect(readAiConfig({ AI_PROVIDER: 'claude', AI_API_KEY: 'k' })).toMatchObject({
      provider: 'anthropic',
      model: 'claude-3-5-haiku-latest',
      baseUrl: 'https://api.anthropic.com',
    })
    expect(readAiConfig({ AI_PROVIDER: 'google', AI_API_KEY: 'k' })).toMatchObject({
      provider: 'gemini',
      model: 'gemini-2.0-flash',
      baseUrl: 'https://generativelanguage.googleapis.com',
    })
  })

  test('model & base URL kustom dinormalisasi', () => {
    const cfg = readAiConfig({
      AI_PROVIDER: 'openai',
      AI_API_KEY: ' k ',
      AI_MODEL: ' llama3.1 ',
      AI_BASE_URL: 'http://localhost:11434/v1/',
    })
    expect(cfg).toEqual({
      provider: 'openai-compatible',
      apiKey: 'k',
      model: 'llama3.1',
      baseUrl: 'http://localhost:11434/v1',
    })
  })

  test('off / nilai tak dikenal menonaktifkan walau key ada', () => {
    expect(aiConfigured({ AI_PROVIDER: 'off', AI_API_KEY: 'k' })).toBe(false)
    expect(aiConfigured({ AI_PROVIDER: 'entah', AI_API_KEY: 'k' })).toBe(false)
  })

  test('key kosong dengan provider terisi tetap nonaktif', () => {
    expect(aiConfigured({ AI_PROVIDER: 'anthropic' })).toBe(false)
  })
})

describe('buildEssayPrompt', () => {
  test('memuat pertanyaan, pedoman, kriteria, dan jawaban', () => {
    const prompt = buildEssayPrompt({
      stem: 'Some people prefer online classes.',
      instructions: 'Fokus pada struktur argumen.',
      rubric: { content: 5, grammar: 4 },
      answer: 'In my opinion, online classes offer flexibility.',
    })
    expect(prompt.user).toContain('Some people prefer online classes.')
    expect(prompt.user).toContain('Fokus pada struktur argumen.')
    expect(prompt.user).toContain('{"content":5,"grammar":4}')
    expect(prompt.user).toContain('In my opinion, online classes offer flexibility.')
    expect(prompt.system).toContain('0-9')
  })

  test('bahasa Inggris memakai instruksi Inggris', () => {
    const prompt = buildEssayPrompt({ stem: 'Q', answer: 'A', language: 'en' })
    expect(prompt.system).toContain('TOEFL Writing/Speaking rater')
    expect(prompt.user).toContain('Student response')
    expect(prompt.user).toContain('Scoring guidance')
  })

  test('jawaban sangat panjang dipotong', () => {
    const prompt = buildEssayPrompt({ stem: 'Q', answer: 'x'.repeat(MAX_ANSWER_CHARS + 500) })
    expect(prompt.user).toContain('[truncated]')
    expect(prompt.user.length).toBeLessThan(MAX_ANSWER_CHARS + 1000)
  })
})

describe('parseSuggestion', () => {
  test('JSON polos', () => {
    expect(parseSuggestion('{"band": 7, "rationale": "Argument jelas."}')).toEqual({ band: 7, rationale: 'Argument jelas.' })
  })

  test('code fence dan teks pembuka', () => {
    expect(parseSuggestion('Berikut hasilnya:\n```json\n{"band": 6.5, "rationale": "Cukup baik."}\n```')).toEqual({
      band: 6.5,
      rationale: 'Cukup baik.',
    })
  })

  test('band string berkoma, clamp 0..9, dan pembulatan 0,5', () => {
    expect(parseSuggestion('{"band":"7,5","rationale":"Baik"}').band).toBe(7.5)
    expect(parseSuggestion('{"band": 12, "rationale": "x"}').band).toBe(9)
    expect(parseSuggestion('{"band": -3, "rationale": "x"}').band).toBe(0)
    expect(parseSuggestion('{"band": 6.3, "rationale": "x"}').band).toBe(6.5)
  })

  test('menerima kunci alternatif', () => {
    expect(parseSuggestion('{"score": 8, "reason": "Sangat baik"}')).toEqual({ band: 8, rationale: 'Sangat baik' })
  })

  test('respons tidak valid melempar invalid_response', () => {
    for (const raw of ['bukan json', '{"band": 7}', '{"rationale": "x"}', '{"band": "abc", "rationale": "x"}']) {
      let err: unknown
      try {
        parseSuggestion(raw)
      } catch (e) {
        err = e
      }
      expect(err).toBeInstanceOf(AiGraderError)
      expect((err as AiGraderError).code).toBe('invalid_response')
    }
  })
})

describe('gradeWithProvider', () => {
  const input = { stem: 'Describe your hometown.', answer: 'My hometown is small but beautiful.', language: 'id' as const }

  test('openai-compatible: URL, header, body, dan parsing', async () => {
    let seen: { url: string; init: RequestInit } | null = null
    const fetcher = (async (url: any, init: any) => {
      seen = { url: String(url), init }
      return jsonResponse({ choices: [{ message: { content: '{"band": 7.5, "rationale": "Deskripsi runtut."}' } }] })
    }) as unknown as typeof fetch

    const cfg: AiConfig = { provider: 'openai-compatible', apiKey: 'sk-1', model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com/v1' }
    const result = await gradeWithProvider(input, cfg, fetcher)

    expect(result).toEqual({ band: 7.5, rationale: 'Deskripsi runtut.', provider: 'openai-compatible', model: 'gpt-4o-mini' })
    expect(seen!.url).toBe('https://api.openai.com/v1/chat/completions')
    expect((seen!.init.headers as Record<string, string>).authorization).toBe('Bearer sk-1')
    const body = JSON.parse(String(seen!.init.body))
    expect(body.model).toBe('gpt-4o-mini')
    expect(body.messages[0].role).toBe('system')
    expect(body.messages[1].content).toContain('My hometown is small but beautiful.')
  })

  test('anthropic: memakai x-api-key dan system terpisah', async () => {
    let seen: { url: string; init: RequestInit } | null = null
    const fetcher = (async (url: any, init: any) => {
      seen = { url: String(url), init }
      return jsonResponse({
        content: [
          { type: 'text', text: '{"band": 8, "rationale": "Vokabulari bagus."}' },
        ],
      })
    }) as unknown as typeof fetch

    const cfg: AiConfig = { provider: 'anthropic', apiKey: 'sk-ant', model: 'claude-3-5-haiku-latest', baseUrl: 'https://api.anthropic.com' }
    const result = await gradeWithProvider(input, cfg, fetcher)

    expect(result.band).toBe(8)
    expect(seen!.url).toBe('https://api.anthropic.com/v1/messages')
    const headers = seen!.init.headers as Record<string, string>
    expect(headers['x-api-key']).toBe('sk-ant')
    expect(headers['anthropic-version']).toBe('2023-06-01')
    const body = JSON.parse(String(seen!.init.body))
    expect(body.system).toContain('penilai ahli')
    expect(body.messages[0].role).toBe('user')
  })

  test('gemini: model di URL, key di query, responseMimeType JSON', async () => {
    let seen: { url: string; init: RequestInit } | null = null
    const fetcher = (async (url: any, init: any) => {
      seen = { url: String(url), init }
      return jsonResponse({ candidates: [{ content: { parts: [{ text: '{"band": 6, "rationale": "Memadai."}' }] } }] })
    }) as unknown as typeof fetch

    const cfg: AiConfig = { provider: 'gemini', apiKey: 'gem-key', model: 'gemini-2.0-flash', baseUrl: 'https://generativelanguage.googleapis.com' }
    const result = await gradeWithProvider(input, cfg, fetcher)

    expect(result).toMatchObject({ band: 6, rationale: 'Memadai.', provider: 'gemini' })
    expect(seen!.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=gem-key',
    )
    const body = JSON.parse(String(seen!.init.body))
    expect(body.generationConfig.responseMimeType).toBe('application/json')
    expect(body.contents[0].parts[0].text).toContain('Describe your hometown.')
  })

  test('HTTP error menjadi provider_error dengan status', async () => {
    const fetcher = (async () => new Response('upstream down', { status: 500 })) as unknown as typeof fetch
    const cfg: AiConfig = { provider: 'openai-compatible', apiKey: 'k', model: 'm', baseUrl: 'https://x.test/v1' }
    let err: unknown
    try {
      await gradeWithProvider(input, cfg, fetcher)
    } catch (e) {
      err = e
    }
    expect(err).toBeInstanceOf(AiGraderError)
    expect((err as AiGraderError).code).toBe('provider_error')
    expect((err as AiGraderError).message).toContain('HTTP 500')
  })

  test('timeout / jaringan gagal menjadi provider_error', async () => {
    const fetcher = (async () => {
      const e = new Error('timeout')
      e.name = 'TimeoutError'
      throw e
    }) as unknown as typeof fetch
    const cfg: AiConfig = { provider: 'openai-compatible', apiKey: 'k', model: 'm', baseUrl: 'https://x.test/v1' }
    await expect(gradeWithProvider(input, cfg, fetcher)).rejects.toMatchObject({ code: 'provider_error' })
  })

  test('konten bukan JSON menjadi invalid_response', async () => {
    const fetcher = (async () =>
      jsonResponse({ choices: [{ message: { content: 'Maaf, saya tidak bisa menilai.' } }] })) as unknown as typeof fetch
    const cfg: AiConfig = { provider: 'openai-compatible', apiKey: 'k', model: 'm', baseUrl: 'https://x.test/v1' }
    await expect(gradeWithProvider(input, cfg, fetcher)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  test('belum dikonfigurasi tidak memanggil fetch', async () => {
    let called = false
    const fetcher = (async () => {
      called = true
      return jsonResponse({})
    }) as unknown as typeof fetch
    await expect(gradeWithProvider(input, readAiConfig({}), fetcher)).rejects.toMatchObject({ code: 'not_configured' })
    expect(called).toBe(false)
  })

  test('gradeEssay memakai config override', async () => {
    const fetcher = (async () =>
      jsonResponse({ choices: [{ message: { content: '{"band": 5, "rationale": "Perlu perbaikan."}' } }] })) as unknown as typeof fetch
    const result = await gradeEssay(input, {
      config: { provider: 'openai-compatible', apiKey: 'k', model: 'custom', baseUrl: 'https://x.test/v1' },
      fetcher,
    })
    expect(result).toEqual({ band: 5, rationale: 'Perlu perbaikan.', provider: 'openai-compatible', model: 'custom' })
  })
})

describe('helper lain', () => {
  test('extractProviderText tahan terhadap bentuk tak terduga', () => {
    expect(extractProviderText('openai-compatible', {})).toBe('')
    expect(extractProviderText('anthropic', { content: 'x' })).toBe('')
    expect(extractProviderText('gemini', { candidates: [] })).toBe('')
    expect(
      extractProviderText('openai-compatible', { choices: [{ message: { content: [{ type: 'text', text: 'a' }] } }] }),
    ).toBe('a')
  })

  test('pesan error mengikuti bahasa', () => {
    expect(aiErrorMessage('not_configured', 'id')).toContain('belum dikonfigurasi')
    expect(aiErrorMessage('not_configured', 'en')).toContain('not configured')
  })
})

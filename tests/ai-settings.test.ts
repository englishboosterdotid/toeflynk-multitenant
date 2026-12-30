import { describe, expect, test } from 'bun:test'
import {
  AiSettingsError,
  decryptSecret,
  encryptSecret,
  maskKey,
  normalizeAiSettingsInput,
  resolveConfig,
  tenantConfigFromRow,
} from '../server/services/ai-settings'
import { readAiConfig } from '../server/services/ai-grader'

describe('enkripsi API key', () => {
  test('round-trip dan ciphertext berbeda tiap enkripsi', () => {
    const enc1 = encryptSecret('sk-rahasia-1234', 'secret-a')
    const enc2 = encryptSecret('sk-rahasia-1234', 'secret-a')
    expect(enc1).not.toBeNull()
    expect(enc1).not.toBe(enc2)
    expect(enc1!.startsWith('v1:')).toBe(true)
    expect(enc1).not.toContain('sk-rahasia')
    expect(decryptSecret(enc1, 'secret-a')).toBe('sk-rahasia-1234')
    expect(decryptSecret(enc2, 'secret-a')).toBe('sk-rahasia-1234')
  })

  test('secret berbeda / data dirusak tidak menghasilkan key', () => {
    const enc = encryptSecret('sk-rahasia-1234', 'secret-a')!
    expect(decryptSecret(enc, 'secret-b')).toBe('')
    const parts = enc.split(':')
    parts[3] = 'AAAA' + parts[3].slice(4)
    expect(decryptSecret(parts.join(':'), 'secret-a')).toBe('')
  })

  test('kosong dan plaintext lama ditangani', () => {
    expect(encryptSecret('   ')).toBeNull()
    expect(decryptSecret(null)).toBe('')
    expect(decryptSecret('')).toBe('')
    expect(decryptSecret('sk-plaintext-lama')).toBe('sk-plaintext-lama')
  })

  test('maskKey hanya memperlihatkan 4 karakter akhir', () => {
    expect(maskKey('sk-abcdefgh1234')).toBe('…1234')
    expect(maskKey('abcd')).toBe('…')
    expect(maskKey('')).toBe('')
  })
})

describe('resolusi konfigurasi AI (tenant vs env)', () => {
  const env = { AI_PROVIDER: 'anthropic', AI_API_KEY: 'env-key', AI_MODEL: 'claude-env' }

  test('tenantConfigFromRow mengabaikan inherit / key kosong', () => {
    expect(tenantConfigFromRow(null)).toBeNull()
    expect(tenantConfigFromRow({ provider: 'inherit', apiKey: 'sk-1', model: null, baseUrl: null })).toBeNull()
    expect(tenantConfigFromRow({ provider: 'openai-compatible', apiKey: '  ', model: null, baseUrl: null })).toBeNull()
  })

  test('tenantConfigFromRow memakai default provider untuk model/base URL kosong', () => {
    const cfg = tenantConfigFromRow({ provider: 'gemini', apiKey: 'gem-key', model: null, baseUrl: null })!
    expect(cfg).toEqual({
      provider: 'gemini',
      apiKey: 'gem-key',
      model: 'gemini-2.0-flash',
      baseUrl: 'https://generativelanguage.googleapis.com',
    })
  })

  test('kunci tenant menang atas env', () => {
    const tenantCfg = readAiConfig({
      AI_PROVIDER: 'openai-compatible',
      AI_API_KEY: 'tenant-key',
      AI_MODEL: 'tenant-model',
      AI_BASE_URL: 'http://localhost:11434/v1/',
    })
    const resolved = resolveConfig(tenantCfg, env)
    expect(resolved.source).toBe('tenant')
    expect(resolved.config).toMatchObject({ provider: 'openai-compatible', apiKey: 'tenant-key', model: 'tenant-model' })
    expect(resolved.config.baseUrl).toBe('http://localhost:11434/v1')
  })

  test('tanpa kunci tenant memakai env sebagai fallback', () => {
    const resolved = resolveConfig(null, env)
    expect(resolved.source).toBe('env')
    expect(resolved.config).toMatchObject({ provider: 'anthropic', apiKey: 'env-key', model: 'claude-env' })
  })

  test('tanpa tenant dan tanpa env berarti off', () => {
    const resolved = resolveConfig(null, {})
    expect(resolved.source).toBe('off')
    expect(resolved.config.provider).toBe('off')
  })
})

describe('normalizeAiSettingsInput', () => {
  test('inherit membersihkan kunci/model/base URL tetapi mempertahankan batas', () => {
    expect(
      normalizeAiSettingsInput(
        { provider: 'inherit', apiKey: 'sk-baru', model: 'm', baseUrl: 'https://x.test', monthlyLimit: 25 },
        'sk-lama',
      ),
    ).toEqual({ provider: 'inherit', apiKey: null, model: null, baseUrl: null, monthlyLimit: 25, autoGrade: false })
  })

  test('kunci sendiri wajib diisi atau sudah tersimpan', () => {
    expect(() => normalizeAiSettingsInput({ provider: 'anthropic', apiKey: '' })).toThrow(AiSettingsError)
    expect(() => normalizeAiSettingsInput({ provider: 'anthropic', apiKey: ' ab ' })).toThrow(AiSettingsError)
    expect(normalizeAiSettingsInput({ provider: 'anthropic', apiKey: '' }, 'sk-lama').apiKey).toBe('sk-lama')
    expect(normalizeAiSettingsInput({ provider: 'anthropic', apiKey: ' sk-baru ' }, 'sk-lama').apiKey).toBe('sk-baru')
  })

  test('normalisasi model, base URL, dan batas bulanan', () => {
    const out = normalizeAiSettingsInput({
      provider: 'openai-compatible',
      apiKey: 'sk-baru',
      model: '  llama3.1  ',
      baseUrl: ' http://localhost:11434/v1/// ',
      monthlyLimit: 12.9,
    })
    expect(out).toEqual({
      provider: 'openai-compatible',
      apiKey: 'sk-baru',
      model: 'llama3.1',
      baseUrl: 'http://localhost:11434/v1',
      monthlyLimit: 12,
      autoGrade: false,
    })
  })

  test('base URL tanpa http(s) ditolak; batas di-clamp', () => {
    expect(() =>
      normalizeAiSettingsInput({ provider: 'openai-compatible', apiKey: 'sk-baru', baseUrl: 'ftp://x.test' }),
    ).toThrow(AiSettingsError)
    expect(normalizeAiSettingsInput({ provider: 'inherit', monthlyLimit: -5 }).monthlyLimit).toBe(0)
    expect(normalizeAiSettingsInput({ provider: 'inherit', monthlyLimit: 9_999_999 }).monthlyLimit).toBe(1_000_000)
  })

  test('provider tak dikenal ditolak', () => {
    expect(() =>
      normalizeAiSettingsInput({ provider: 'entah' as any, apiKey: 'sk-baru' }),
    ).toThrow(AiSettingsError)
  })
})

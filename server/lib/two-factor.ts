/**
 * 2FA berbasis TOTP (RFC 6238) + token tantangan login sementara.
 * Tanpa dependensi eksternal — cukup node:crypto.
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Encode(buffer: Buffer): string {
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of buffer) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  return output
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const ch of clean) {
    const index = BASE32_ALPHABET.indexOf(ch)
    if (index === -1) continue
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

export function generateTotpSecret(bytes = 20): string {
  return base32Encode(randomBytes(bytes))
}

export function hotp(secret: string, counter: number, digits = 6): string {
  const key = base32Decode(secret)
  const message = Buffer.alloc(8)
  message.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac('sha1', key).update(message).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3]
  return String(binary % 10 ** digits).padStart(digits, '0')
}

export function totpCode(secret: string, timeMs = Date.now(), stepSec = 30, digits = 6): string {
  return hotp(secret, Math.floor(timeMs / 1000 / stepSec), digits)
}

export function verifyTotp(
  secret: string,
  code: string,
  options: { time?: number; window?: number; stepSec?: number; digits?: number } = {},
): boolean {
  const digits = options.digits ?? 6
  const stepSec = options.stepSec ?? 30
  const window = options.window ?? 1
  const time = options.time ?? Date.now()
  const clean = code.replace(/\s+/g, '')
  if (!new RegExp(`^\\d{${digits}}$`).test(clean)) return false

  const counter = Math.floor(time / 1000 / stepSec)
  const target = Buffer.from(clean)
  for (let offset = -window; offset <= window; offset++) {
    const candidate = Buffer.from(hotp(secret, counter + offset, digits))
    if (candidate.length === target.length && timingSafeEqual(candidate, target)) return true
  }
  return false
}

export function totpUri(params: {
  secret: string
  email: string
  issuer?: string
  digits?: number
  period?: number
}): string {
  const issuer = params.issuer ?? 'Toeflynk'
  const digits = params.digits ?? 6
  const period = params.period ?? 30
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.email)}`
  return `otpauth://totp/${label}?secret=${params.secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${digits}&period=${period}`
}

/* --------------------------- kode pemulihan --------------------------- */

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const RECOVERY_CODE_COUNT = 8

export function normalizeRecoveryCode(code: string) {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** Hanya hash yang disimpan; plaintext ditampilkan sekali ke pengguna. */
export function hashRecoveryCode(code: string) {
  return createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex')
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes: string[] = []
  while (codes.length < count) {
    let raw = ''
    for (let i = 0; i < 8; i++) raw += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]
    const code = `${raw.slice(0, 4)}-${raw.slice(4)}`
    if (!codes.includes(code)) codes.push(code)
  }
  return codes
}

/** Pakai satu kode pemulihan: bila cocok, hash-nya dihapus dari daftar. */
export function consumeRecoveryCode(
  hashes: string[] | null | undefined,
  code: string,
): { ok: boolean; remaining: string[] } {
  const list = Array.isArray(hashes) ? hashes : []
  const target = hashRecoveryCode(code)
  const index = list.indexOf(target)
  if (index === -1) return { ok: false, remaining: list }
  return { ok: true, remaining: list.filter((_, i) => i !== index) }
}

const safeEqualText = (a: string, b: string) => {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

export const TWO_FACTOR_CHALLENGE_TTL_MS = 5 * 60_000

/** Token sementara setelah kata sandi benar; ditukar dengan kode TOTP. */
export function signTwoFactorChallenge(
  userId: string,
  secret: string,
  now = Date.now(),
  ttlMs = TWO_FACTOR_CHALLENGE_TTL_MS,
): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: now + ttlMs, n: randomBytes(6).toString('hex') }),
  ).toString('base64url')
  const signature = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

export function verifyTwoFactorChallenge(
  token: string,
  secret: string,
  now = Date.now(),
): { ok: true; userId: string } | { ok: false } {
  const parts = token.split('.')
  if (parts.length !== 2) return { ok: false }
  const [payload, signature] = parts
  const expected = createHmac('sha256', secret).update(payload).digest('base64url')
  if (!safeEqualText(signature, expected)) return { ok: false }
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (!data?.uid || typeof data.exp !== 'number' || data.exp < now) return { ok: false }
    return { ok: true, userId: String(data.uid) }
  } catch {
    return { ok: false }
  }
}

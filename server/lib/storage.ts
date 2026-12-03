import { AwsClient } from 'aws4fetch'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { config, hasR2 } from '../config'

export const ALLOWED_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'm4a',
  'audio/webm': 'webm',
  'application/pdf': 'pdf',
}

const r2 = hasR2
  ? new AwsClient({
      accessKeyId: config.r2.accessKeyId,
      secretAccessKey: config.r2.secretAccessKey,
      service: 's3',
      region: 'auto',
    })
  : null

const endpoint = config.r2.endpoint || `https://${config.r2.accountId}.r2.cloudflarestorage.com`

export interface StoredObject {
  provider: 'r2' | 'local'
  bucket: string
  key: string
  url: string
  mime: string
  size: number
}

export function buildKey(tenantId: string | null, mime: string, originalName?: string) {
  const ext = ALLOWED_MIME[mime] ?? (extname(originalName ?? '').replace('.', '') || 'bin')
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const scope = tenantId ? `t/${tenantId}` : 'platform'
  return `${scope}/${y}/${m}/${crypto.randomUUID()}.${ext}`
}

export function publicUrl(key: string) {
  if (config.r2.publicBaseUrl) return `${config.r2.publicBaseUrl}/${key}`
  return `/uploads/${key}`
}

export async function putObject(params: {
  key: string
  body: ArrayBuffer | Uint8Array
  mime: string
  size: number
}): Promise<StoredObject> {
  const { key, body, mime, size } = params

  if (r2) {
    const target = `${endpoint}/${config.r2.bucket}/${key}`
    const res = await r2.fetch(target, {
      method: 'PUT',
      body: body as any,
      headers: {
        'Content-Type': mime,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new Error(`R2 upload gagal (${res.status}): ${detail.slice(0, 200)}`)
    }
    return {
      provider: 'r2',
      bucket: config.r2.bucket,
      key,
      url: publicUrl(key),
      mime,
      size,
    }
  }

  const target = join(process.cwd(), config.uploadDir, key)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, Buffer.from(body as any))
  return {
    provider: 'local',
    bucket: 'local',
    key,
    url: `/uploads/${key}`,
    mime,
    size,
  }
}

export async function presignGet(key: string, expiresIn = 3600): Promise<string> {
  if (!r2) return `/uploads/${key}`
  const target = new URL(`${endpoint}/${config.r2.bucket}/${key}`)
  target.searchParams.set('X-Amz-Expires', String(expiresIn))
  const signed = await r2.sign(target.toString(), {
    method: 'GET',
    aws: { signQuery: true },
  })
  return signed.url
}

export function validateUpload(mime: string, size: number) {
  if (!ALLOWED_MIME[mime]) {
    return `Tipe file tidak didukung (${mime}). Gunakan gambar, audio, atau PDF.`
  }
  if (size > config.maxUploadMb * 1024 * 1024) {
    return `Ukuran file melebihi ${config.maxUploadMb} MB.`
  }
  return null
}

import type { Context, Next } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { ZodError } from 'zod'

export async function errorHandler(err: Error, c: Context) {
  if (err instanceof HTTPException) {
    return c.json({ error: err.message }, err.status)
  }
  if (err instanceof ZodError) {
    const first = err.issues[0]
    return c.json(
      { error: first ? `${first.path.join('.')}: ${first.message}` : 'Data tidak valid', issues: err.issues },
      422,
    )
  }
  console.error('[error]', c.req.method, c.req.path, err)
  return c.json({ error: 'Terjadi kesalahan pada server' }, 500)
}

export const notFound = (c: Context) => c.json({ error: 'Tidak ditemukan' }, 404)

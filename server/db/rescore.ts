/**
 * Hitung ulang skor semua attempt yang sudah dinilai memakai tabel konversi
 * yang berlaku sekarang. Jalankan setelah mengubah score_bands.
 *
 *   bun run db:rescore
 */
import { eq, inArray } from 'drizzle-orm'
import { db, sql as pg } from './client'
import { attempts } from './schema'
import { finalizeAttempt } from '../routes/student'

export async function rescore() {
  const rows = await db
    .select({ id: attempts.id })
    .from(attempts)
    .where(inArray(attempts.status, ['graded', 'submitted']))

  let done = 0
  let failed = 0

  for (const row of rows) {
    try {
      await finalizeAttempt(row.id, { force: true })
      done += 1
    } catch (error) {
      failed += 1
      console.error(`  ✗ ${row.id}:`, error instanceof Error ? error.message : error)
    }
  }

  return { total: rows.length, done, failed }
}

if (import.meta.main) {
  rescore()
    .then(async (result) => {
      console.log(`✓ rescore selesai: ${result.done}/${result.total} attempt, ${result.failed} gagal`)
      await pg.end()
      process.exit(result.failed ? 1 : 0)
    })
    .catch(async (error) => {
      console.error('✗ gagal:', error)
      await pg.end().catch(() => {})
      process.exit(1)
    })
}

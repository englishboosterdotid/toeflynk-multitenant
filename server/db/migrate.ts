import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { db, sql } from './client'

export async function runMigrations() {
  await migrate(db, { migrationsFolder: 'drizzle' })
}

if (import.meta.main) {
  runMigrations()
    .then(async () => {
      console.log('✓ migrasi selesai')
      await sql.end()
      process.exit(0)
    })
    .catch(async (err) => {
      console.error('✗ migrasi gagal:', err)
      await sql.end()
      process.exit(1)
    })
}

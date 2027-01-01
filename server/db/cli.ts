/**
 * Satu pintu untuk tugas database. Dipakai oleh skrip npm (`bun run …`) dan oleh
 * image produksi (`node dist/server/db/cli.js <perintah>`), karena `import.meta.main`
 * hanya ada di Bun dan tidak bisa diandalkan setelah di-bundle untuk Node.
 *
 *   node dist/server/db/cli.js migrate
 *   node dist/server/db/cli.js seed
 *   node dist/server/db/cli.js scoring
 *   node dist/server/db/cli.js rescore
 *   node dist/server/db/cli.js sweep
 *   node dist/server/db/cli.js reset --yes
 */
import { runMigrations } from './migrate'
import { patchBlog } from './patch-blog'
import { patchMarlins } from './patch-marlins'
import { patchScoring } from './patch-scoring'
import { rescore } from './rescore'
import { seed } from './seed'
import { sql as pg } from './client'
import { sweepExpiredOrders } from '../services/maintenance'

const COMMANDS = ['migrate', 'seed', 'scoring', 'marlins', 'blog', 'rescore', 'sweep', 'reset'] as const
type Command = (typeof COMMANDS)[number]

async function reset() {
  // Menghapus seluruh tabel di schema public. Destruktif — butuh --yes.
  await pg.unsafe(`
    DO $$
    DECLARE r RECORD;
    BEGIN
      FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP
        EXECUTE 'DROP TABLE IF EXISTS ' || quote_ident(r.tablename) || ' CASCADE';
      END LOOP;
    END $$;
  `)
  console.log('✓ semua tabel di schema public dihapus')
}

async function main() {
  const command = process.argv[2] as Command | undefined

  if (!command || !COMMANDS.includes(command)) {
    console.error(`Perintah tidak dikenal. Pilih salah satu: ${COMMANDS.join(', ')}`)
    process.exit(1)
  }

  if (command === 'reset' && !process.argv.includes('--yes')) {
    console.error('reset menghapus SEMUA data. Tambahkan --yes kalau benar-benar yakin.')
    process.exit(1)
  }

  switch (command) {
    case 'migrate':
      await runMigrations()
      console.log('✓ migrasi selesai')
      break
    case 'seed': {
      const info = await seed()
      console.log('✓ seed selesai')
      console.log(JSON.stringify(info, null, 2))
      break
    }
    case 'scoring': {
      const result = await patchScoring()
      const marlins = await patchMarlins()
      console.log(`✓ score_bands diselaraskan: ${result.updated} diperbarui, ${result.inserted} ditambahkan`)
      console.log(
        `✓ data Marlins: profil ${marlins.profile ? 'dibuat' : 'ada'}, ${marlins.families} family baru, ${marlins.questions} soal baru, ${marlins.questionsUpdated} soal diperbarui, ${marlins.templates} template baru, offering ${marlins.offering ? 'dibuat' : 'ada'}`,
      )
      break
    }
    case 'marlins': {
      const result = await patchMarlins()
      console.log(
        `✓ data Marlins siap: profil ${result.profile ? 'dibuat' : 'ada'}, ${result.families} family baru, ${result.questions} soal baru, ${result.questionsUpdated} soal diperbarui, ${result.templates} template baru, offering ${result.offering ? 'dibuat' : 'ada'}`,
      )
      break
    }
    case 'blog': {
      const result = await patchBlog()
      console.log(
        `✓ artikel blog: ${result.inserted} baru, ${result.skipped} sudah ada${result.slugs.length ? ` (${result.slugs.join(', ')})` : ''}`,
      )
      break
    }
    case 'rescore': {
      const result = await rescore()
      console.log(`✓ rescore selesai: ${result.done}/${result.total} attempt, ${result.failed} gagal`)
      if (result.failed) process.exitCode = 1
      break
    }
    case 'sweep': {
      const count = await sweepExpiredOrders()
      console.log(`✓ sapuan selesai: ${count} pesanan ditandai expired`)
      break
    }
    case 'reset':
      await reset()
      break
  }
}

main()
  .then(async () => {
    await pg.end()
    process.exit(process.exitCode ?? 0)
  })
  .catch(async (error) => {
    console.error('✗ gagal:', error)
    await pg.end().catch(() => {})
    process.exit(1)
  })

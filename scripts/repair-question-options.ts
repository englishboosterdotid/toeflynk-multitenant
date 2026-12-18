/**
 * CLI: isi opsi soal MC yang kosong. Menyimpan salinan JSON dari baris yang
 * akan diubah ke `tmp/` sebelum menulis, sehingga perbaikan bisa dibatalkan.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '../server/db/client'
import { partFamilies, questionBank } from '../server/db/schema'
import { repairEmptyQuestionOptions } from '../server/db/repair-options'

const backupPath = resolve('tmp', `question-options-backup-${Date.now()}.json`)

const before = await db
  .select({
    id: questionBank.id,
    familyCode: partFamilies.code,
    stem: questionBank.stem,
    optionsJson: questionBank.optionsJson,
    correctJson: questionBank.correctJson,
  })
  .from(questionBank)
  .innerJoin(partFamilies, eq(partFamilies.id, questionBank.familyId))
  .where(
    and(
      sql`question_bank.options_json = '[]'::jsonb`,
      sql`question_bank.correct_json = '[]'::jsonb`,
    ),
  )

mkdirSync(resolve('tmp'), { recursive: true })
writeFileSync(backupPath, JSON.stringify(before, null, 2))
console.log(`Cadangan ${before.length} baris ditulis ke ${backupPath}`)

const result = await repairEmptyQuestionOptions()
console.log(`Diperiksa : ${result.scanned} soal MC/multi dengan opsi kosong`)
console.log(`Diperbaiki: ${result.repaired} soal`)
if (result.skippedFamilies.length) {
  console.log(`Dilewati (keluarga tanpa pola opsi): ${result.skippedFamilies.join(', ')}`)
}
console.log('Per keluarga:', JSON.stringify(result.byFamily, null, 2))

const remainingResult: any = await db.execute(sql`
  select count(*)::int as n from question_bank
  where type in ('mc','multi') and options_json = '[]'::jsonb
`)
const remainingRows = Array.isArray(remainingResult) ? remainingResult : (remainingResult?.rows ?? [])
const remainingCount = Number(remainingRows[0]?.n ?? -1)
console.log(`Sisa soal MC tanpa opsi: ${remainingCount}`)
process.exit(remainingCount === 0 ? 0 : 1)

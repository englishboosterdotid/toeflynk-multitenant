/**
 * Menyelaraskan score_bands ke tabel konversi resmi (lookup).
 *
 * Jalankan: bun run db:scoring
 *
 * Idempoten — aman dijalankan berulang. Band yang belum ada akan dibuat,
 * band linear lama untuk partKey yang sama akan diperbarui.
 */
import { and, eq } from 'drizzle-orm'
import { db, sql as pg } from './client'
import { scoreBands, scoringProfiles } from './schema'
import { ITP_FULL_RAW, itpMap, toeicMap } from '../services/conversion'

interface Spec {
  examType: 'toefl_itp' | 'toeic_lr'
  partKey: string
  rawMax: number
  outMin: number
  outMax: number
  mapJson: Record<string, number>
}

const SPECS: Spec[] = [
  { examType: 'toefl_itp', partKey: 'listening', rawMax: ITP_FULL_RAW.listening, outMin: 31, outMax: 68, mapJson: itpMap('listening') },
  { examType: 'toefl_itp', partKey: 'structure', rawMax: ITP_FULL_RAW.structure, outMin: 31, outMax: 68, mapJson: itpMap('structure') },
  { examType: 'toefl_itp', partKey: 'reading', rawMax: ITP_FULL_RAW.reading, outMin: 31, outMax: 68, mapJson: itpMap('reading') },
  { examType: 'toeic_lr', partKey: 'listening', rawMax: 100, outMin: 5, outMax: 495, mapJson: toeicMap('listening') },
  { examType: 'toeic_lr', partKey: 'reading', rawMax: 100, outMin: 5, outMax: 495, mapJson: toeicMap('reading') },
]

export async function patchScoring() {
  const profiles = await db.select().from(scoringProfiles)
  let updated = 0
  let inserted = 0

  for (const spec of SPECS) {
    const targets = profiles.filter((profile) => profile.examType === spec.examType)
    for (const profile of targets) {
      const [existing] = await db
        .select()
        .from(scoreBands)
        .where(and(eq(scoreBands.profileId, profile.id), eq(scoreBands.partKey, spec.partKey), eq(scoreBands.level, 'section')))
        .limit(1)

      const payload = {
        rawMin: 0,
        rawMax: spec.rawMax,
        outMin: spec.outMin,
        outMax: spec.outMax,
        mode: 'lookup',
        mapJson: spec.mapJson,
      }

      if (existing) {
        await db.update(scoreBands).set(payload).where(eq(scoreBands.id, existing.id))
        updated += 1
      } else {
        await db.insert(scoreBands).values({
          id: `sbd_${Math.random().toString(36).slice(2, 12)}`,
          profileId: profile.id,
          partKey: spec.partKey,
          level: 'section',
          ...payload,
        })
        inserted += 1
      }
    }
  }

  return { updated, inserted }
}

if (import.meta.main) {
  patchScoring()
    .then(async (result) => {
      console.log(`✓ score_bands diselaraskan: ${result.updated} diperbarui, ${result.inserted} ditambahkan`)
      await pg.end()
      process.exit(0)
    })
    .catch(async (error) => {
      console.error('✗ gagal:', error)
      await pg.end().catch(() => {})
      process.exit(1)
    })
}

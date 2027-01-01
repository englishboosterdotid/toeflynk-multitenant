/**
 * CLI: buat berkas audio untuk soal listening dari `extraJson.transcript`.
 *
 * Memakai endpoint text-to-speech yang kompatibel OpenAI:
 *   TTS_API_URL   (default https://api.openai.com/v1/audio/speech)
 *   TTS_API_KEY   (wajib)
 *   TTS_MODEL     (default gpt-4o-mini-tts)
 *   TTS_VOICE     (default alloy)
 *
 * Audio disimpan lewat storage aplikasi (R2 bila R2_* diatur, selain itu folder uploads lokal),
 * lalu `question_bank.audio_url` diisi URL publiknya. Tanpa berkas audio pun, siswa tetap bisa
 * memutar soal listening lewat text-to-speech browser dari `extraJson.transcript`.
 *
 * Pemakaian: bun run audio:listening [--force] [--family marlins.listening]
 */
import { and, eq, isNotNull } from 'drizzle-orm'
import { db } from '../server/db/client'
import { partFamilies, questionBank } from '../server/db/schema'
import { putObject } from '../server/lib/storage'

const args = process.argv.slice(2)
const force = args.includes('--force')
const familyCode = args.includes('--family') ? args[args.indexOf('--family') + 1] : 'marlins.listening'

const apiKey = process.env.TTS_API_KEY ?? ''
const apiUrl = process.env.TTS_API_URL ?? 'https://api.openai.com/v1/audio/speech'
const model = process.env.TTS_MODEL ?? 'gpt-4o-mini-tts'
const voice = process.env.TTS_VOICE ?? 'alloy'

if (!apiKey) {
  console.error('✗ TTS_API_KEY belum diatur. Contoh: TTS_API_KEY=sk-... bun run audio:listening')
  process.exit(1)
}

const rows = await db
  .select({
    id: questionBank.id,
    transcript: questionBank.extraJson,
    audioUrl: questionBank.audioUrl,
  })
  .from(questionBank)
  .innerJoin(partFamilies, eq(partFamilies.id, questionBank.familyId))
  .where(and(eq(partFamilies.code, familyCode), isNotNull(questionBank.extraJson)))

const targets = rows.filter((row) => {
  const transcript = String((row.transcript as Record<string, unknown> | null)?.transcript ?? '').trim()
  return transcript.length > 0 && (force || !row.audioUrl)
})

if (!targets.length) {
  console.log(`✓ Tidak ada soal listening yang perlu dibuatkan audio (${rows.length} soal diperiksa).`)
  process.exit(0)
}

let done = 0
let failed = 0
for (const row of targets) {
  const transcript = String((row.transcript as Record<string, unknown>).transcript).trim()
  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model, voice, input: transcript, response_format: 'mp3' }),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new Error(`TTS gagal (${res.status}): ${detail.slice(0, 200)}`)
    }
    const buffer = new Uint8Array(await res.arrayBuffer())
    if (!buffer.byteLength) throw new Error('TTS mengembalikan berkas kosong')
    const key = `audio/${familyCode}/${row.id}.mp3`
    const stored = await putObject({ key, body: buffer, mime: 'audio/mpeg', size: buffer.byteLength })
    await db.update(questionBank).set({ audioUrl: stored.url }).where(eq(questionBank.id, row.id))
    done += 1
    console.log(`  ✓ ${row.id} → ${stored.url} (${Math.round(buffer.byteLength / 1024)} KB)`)
  } catch (error) {
    failed += 1
    console.error(`  ✗ ${row.id}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

console.log(`✓ Selesai: ${done} audio dibuat, ${failed} gagal, ${rows.length - targets.length} sudah punya audio.`)
if (failed) process.exitCode = 1
process.exit(process.exitCode ?? 0)

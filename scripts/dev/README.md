# scripts/dev

Skrip verifikasi lokal (API + browser) dan screenshot hasil pengujian. Folder ini
**diabaikan git** (lihat `.gitignore` di root) dan bukan bagian aplikasi.

## Isi

- `verify-p1.ts` … `verify-p6.ts`, `verify-super-i18n.mjs`, dll. — skrip verifikasi
  per batch fitur. Sebagian besar butuh server lokal di `http://127.0.0.1:3000`
  dan database hasil `bun run db:seed`.
- `verify-offline-queue.mjs` — antrean jawaban offline ExamRunner (draft lokal,
  retry saat online).
- `verify-proctor.mjs` — kontrol pengawas: perpanjang waktu & pesan ke peserta.
- `verify-proctor-ui.mjs` — preset tambah waktu, riwayat aksi pengawas, label event di feed monitoring.
- `verify-pause.mjs` — jeda/lanjutkan ujian (jam berhenti, layar siswa terkunci, jawaban ditolak 423).
- `verify-item-analysis.mjs` — analisis butir soal & reliabilitas di halaman analitik.
- `verify-exam-docs.mjs` — dokumen administrasi ujian (kartu ujian, daftar hadir, berita acara) + cetak PDF.
- `verify-stage3.mjs` — ruang tunggu (batas peserta bersamaan), KKM & ulangi ujian, kunci perangkat + reset pengawas. Butuh user uji sementara + entitlement (lihat catatan di skrip).
- `mock-ai-server.mjs` + `verify-ai-grading.mjs` — saran skor esai AI dengan provider tiruan OpenAI-compatible (`node scripts/dev/mock-ai-server.mjs 4011`, lalu jalankan server dengan `AI_PROVIDER=openai-compatible AI_API_KEY=test-key AI_MODEL=mock-rater AI_BASE_URL=http://127.0.0.1:4011/v1`).
- `verify-ai-settings.mjs` — pengaturan AI per tenant (BYOK) + fallback env + batas bulanan + uji koneksi + kartu Pengaturan di panel admin (butuh mock-ai-server dan env AI yang sama).
- `verify-stage-c.mjs` — adapter Ollama (BYOK tanpa key), auto-grade esai saat submit, dan laporan "Saran AI vs nilai guru" di Analitik.
- `load-test.ts` — seed data besar dan ukur waktu respons endpoint utama.
- `shots/` — screenshot hasil verifikasi browser.
- `debug-push-ui.mjs` — utilitas debug Web Push (memakai profil Chrome persisten).

## Menjalankan

```bash
bun run db:migrate && bun run db:seed   # sekali, siapkan DB lokal
bun run build && bun run start          # server di :3000
node scripts/dev/verify-p6.ts           # atau: bun run scripts/dev/verify-p6.ts
node scripts/dev/verify-super-i18n.mjs
```

Skrip browser memakai `playwright-core` dan Chrome lokal
(`C:/Program Files/Google/Chrome/Application/chrome.exe`). Ganti `executablePath`
bila lokasi Chrome berbeda.

## Catatan

- Skrip verifikasi biasanya membuat data uji lalu menghapusnya kembali. Periksa
  output `cleanup` di akhir skrip sebelum menjalankannya di database yang berisi
  data penting.
- Profil Chrome sementara (`.push-profile-*`) dibuat oleh uji Web Push dan boleh
  dihapus kapan saja.
- Screenshot baru dari skrip akan tertulis di `scripts/dev/`; pindahkan ke
  `shots/` bila ingin tetap rapi.

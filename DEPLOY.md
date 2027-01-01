# Deploy Toeflynk

Runbook untuk menjalankan Toeflynk di satu VPS. Stack: **Postgres 18 + Node 22 + nginx**, semuanya lewat Docker Compose.

Prasyarat: Docker Engine 24+, Docker Compose v2, satu domain yang A-record-nya sudah diarahkan ke IP server.

---

## 1. Siapkan server

```bash
# Ubuntu 22.04/24.04
sudo apt update && sudo apt install -y docker.io docker-compose-plugin git
sudo usermod -aG docker $USER   # logout lalu login lagi
```

Buka port 80 dan 443 di firewall:

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 22/tcp
sudo ufw enable
```

## 2. Ambil kode dan konfigurasi

```bash
git clone <repo> /opt/toeflynk && cd /opt/toeflynk
cp .env.example .env
```

Isi `.env`. Minimal yang **wajib** diubah:

```ini
NODE_ENV=production
PUBLIC_BASE_URL=https://toeflynk.id     # tanpa trailing slash
POSTGRES_PASSWORD=<password-acak-kuat>
SESSION_SECRET=<openssl rand -hex 32>
CERT_HMAC_SECRET=<openssl rand -hex 32>
```

Generate secret:

```bash
openssl rand -hex 32
```

> `POSTGRES_PASSWORD`, `SESSION_SECRET`, dan `CERT_HMAC_SECRET` tidak punya nilai default di
> `docker-compose.prod.yml` — compose akan menolak start kalau kosong. Ini disengaja.

Variabel opsional (boleh dikosongkan saat pertama kali jalan):

| Variabel | Efek kalau kosong |
| --- | --- |
| `PAYMENT_PROVIDER` | default `mock` — pembayaran disimulasikan |
| `MIDTRANS_SERVER_KEY` | wajib kalau `PAYMENT_PROVIDER=midtrans` |
| `RESEND_API_KEY` | email hanya ditulis ke log container |
| `R2_*` | upload disimpan lokal di volume `toeflynk_uploads` |
| `AI_PROVIDER` / `AI_API_KEY` | penilaian esai AI nonaktif; tombol "Sarankan skor AI" mengembalikan 503 dan penilaian manual tetap jalan |

## 3. TLS

nginx membaca sertifikat dari `deploy/certs/fullchain.pem` dan `privkey.pem`. Dua pilihan:

**a. Let's Encrypt (disarankan)**

```bash
sudo apt install -y certbot
docker compose -f docker-compose.prod.yml up -d nginx   # butuh cert dulu, lihat catatan
```

Karena nginx butuh sertifikat sebelum start, terbitkan dulu dengan mode standalone:

```bash
# hentikan nginx kalau sedang jalan
docker compose -f docker-compose.prod.yml stop nginx
sudo certbot certonly --standalone -d toeflynk.id -d www.toeflynk.id
sudo mkdir -p deploy/certs
sudo cp /etc/letsencrypt/live/toeflynk.id/fullchain.pem deploy/certs/
sudo cp /etc/letsencrypt/live/toeflynk.id/privkey.pem deploy/certs/
sudo chown -R $USER deploy/certs
```

Perpanjangan otomatis (sertifikat Let's Encrypt berlaku 90 hari):

```bash
# /etc/cron.d/toeflynk-cert
0 3 * * * root certbot renew --quiet --deploy-hook "cp /etc/letsencrypt/live/toeflynk.id/*.pem /opt/toeflynk/deploy/certs/ && docker compose -f /opt/toeflynk/docker-compose.prod.yml exec nginx nginx -s reload"
```

**b. Sertifikat dari CA lain**

Taruh `fullchain.pem` dan `privkey.pem` di `deploy/certs/`. Pastikan urutan chain benar (leaf → intermediate).

**c. Cloudflare Tunnel (tanpa IP publik)**

Cocok untuk server di balik NAT atau mesin pengembangan — tidak perlu membuka port 80/443
sama sekali. Cloudflare yang memegang TLS.

```bash
# di mesin yang menjalankan aplikasi
cloudflared tunnel login                                   # pilih zone, authorize
cloudflared tunnel create toeflynk
cloudflared tunnel route dns toeflynk toeflynk.domain.id
cloudflared tunnel run toeflynk
```

`~/.cloudflared/config.yml`:

```yaml
tunnel: <tunnel-id>
credentials-file: /root/.cloudflared/<tunnel-id>.json
ingress:
  # Pakai 127.0.0.1, bukan "localhost". Di Windows localhost resolve ke ::1
  # lebih dulu, sedangkan server hanya bind ke 0.0.0.0 (IPv4) → 502.
  - hostname: toeflynk.domain.id
    service: http://127.0.0.1:3000
  - service: http_status:404
```

Karena Cloudflare berada di depan aplikasi, **wajib** set:

```ini
PUBLIC_BASE_URL=https://toeflynk.domain.id
TRUST_PROXY=true
```

Tanpa `TRUST_PROXY=true`, semua permintaan terlihat berasal dari satu IP sehingga rate
limiter menganggap seluruh pengguna sebagai satu klien.

> Tunnel yang dikelola dari dashboard Cloudflare (token-based) menyimpan ingress di sisi
> Cloudflare, bukan di `config.yml`. Menambah DNS record saja **tidak cukup** — hostname
> juga harus ada di daftar ingress, kalau tidak Cloudflare membalas 404.

## 4. Jalankan

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

Migrasi database berjalan otomatis saat container `app` start. Cek statusnya:

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f app
curl -s https://toeflynk.id/api/health
```

Respons yang diharapkan:

```json
{"ok":true,"db":"up","tenants":0,"mail":"console","storage":"local","rateLimit":0,"time":"..."}
```

Kalau `db` bukan `"up"`, periksa `POSTGRES_PASSWORD` dan pastikan container `db` healthy.

Sebelum membuka akses publik (atau setelah mengubah `.env`), jalankan preflight. Skrip ini memeriksa `SESSION_SECRET`/`CERT_HMAC_SECRET` (bukan default), `PUBLIC_BASE_URL`, kredensial pembayaran, email, R2, VAPID, domain kustom, `TRUST_PROXY`, koneksi database, dan migrasi tertunda — keluar dengan kode 1 bila ada butir gagal:

```bash
# di dalam container produksi (sudah dibundel saat build)
docker compose -f docker-compose.prod.yml exec app node dist/server/preflight.js
# di mesin dev/CI
bun run preflight
```

## 5. Isi data awal

Image produksi menyertakan CLI database. Seed membuat part family, template ujian,
scoring profile, dan dua tenant demo:

```bash
docker compose -f docker-compose.prod.yml exec app node dist/server/db/cli.js seed
```

Perintah lain yang tersedia:

```bash
node dist/server/db/cli.js migrate    # terapkan migrasi (juga jalan otomatis saat boot)
node dist/server/db/cli.js scoring    # selaraskan score_bands ke tabel konversi terbaru
node dist/server/db/cli.js rescore    # hitung ulang skor attempt lama
node dist/server/db/cli.js reset --yes  # HAPUS semua tabel — hanya untuk staging
```

Setelah seed, login sebagai superadmin lalu **ganti password default** sebelum membuka
pendaftaran. Kalau tidak ingin data demo di produksi, lewati langkah ini dan buat tenant
pertama lewat `/daftar`.

## 6. Pembayaran

Set `PAYMENT_PROVIDER=midtrans` dan isi kredensial:

```ini
PAYMENT_PROVIDER=midtrans
MIDTRANS_SERVER_KEY=SB-Mid-server-xxxx
MIDTRANS_CLIENT_KEY=SB-Mid-client-xxxx
MIDTRANS_IS_PRODUCTION=false      # true setelah uji sandbox lolos
```

Daftarkan URL webhook di dashboard Midtrans:

```
https://toeflynk.id/api/webhooks/midtrans
```

Untuk Xendit, gunakan `/api/webhooks/xendit` dan isi `XENDIT_CALLBACK_TOKEN` dengan nilai yang sama seperti di dashboard.

Setelah mengubah `.env`, restart app:

```bash
docker compose -f docker-compose.prod.yml up -d app
```

## 7. Email

1. Verifikasi domain di [Resend](https://resend.com) (tambahkan record DNS SPF + DKIM).
2. Buat API key, isi `RESEND_API_KEY`.
3. Set `MAIL_FROM` memakai domain yang sudah diverifikasi, mis. `Toeflynk <no-reply@toeflynk.id>`.

Uji alur lupa password dari UI. Kalau `RESEND_API_KEY` kosong, tautan reset hanya muncul di `docker compose logs app`.

## 8. Storage

Kalau `R2_*` kosong, file disimpan di volume `toeflynk_uploads`. Ini bekerja untuk satu instance, tetapi **tidak** untuk multi-instance dan tidak punya CDN. Untuk produksi serius, isi:

```ini
R2_ACCOUNT_ID=...
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET=toeflynk
R2_PUBLIC_BASE_URL=https://cdn.toeflynk.id
```

## 9. Backup

Database adalah satu-satunya state yang tidak bisa direkonstruksi. `scripts/backup-db.sh` membuat dump `pg_dump -Fc` terkompresi, menghapus backup lebih tua dari `BACKUP_RETAIN_DAYS` (default 14 hari), dan menyalin ke penyimpanan objek bila `BACKUP_RCLONE_REMOTE` (rclone) atau `BACKUP_S3_BUCKET` (+ opsional `BACKUP_S3_ENDPOINT_URL` untuk R2) diisi:

```bash
# uji manual
BACKUP_RCLONE_REMOTE=r2:toeflynk-backup ./scripts/backup-db.sh /var/backups/toeflynk
```

Contoh cron lengkap dengan salinan off-site dan alert bila gagal (ping ke Healthchecks.io; tidak ada ping dalam 24 jam = notifikasi):

```bash
# /etc/cron.d/toeflynk-backup
SHELL=/bin/bash
# 02:30 dump harian → R2 → ping sukses/gagal
30 2 * * * root cd /opt/toeflynk && BACKUP_RCLONE_REMOTE=r2:toeflynk-backup ./scripts/backup-db.sh /var/backups/toeflynk >> /var/log/toeflynk-backup.log 2>&1 && curl -fsS -m 10 --retry 3 https://hc-ping.com/<uuid-backup> || curl -fsS -m 10 --retry 3 https://hc-ping.com/<uuid-backup>/fail
# 03:15 uji restore mingguan ke database sementara (Minggu)
15 3 * * 0 root cd /opt/toeflynk && ./scripts/verify-backup.sh /var/backups/toeflynk/$(ls -t /var/backups/toeflynk | head -1) >> /var/log/toeflynk-restore.log 2>&1 && curl -fsS -m 10 https://hc-ping.com/<uuid-restore> || curl -fsS -m 10 https://hc-ping.com/<uuid-restore>/fail
```

- `scripts/verify-backup.sh` memulihkan dump ke database sementara `toeflynk_restore_check_*`, memeriksa tabel inti (`tenants`, `users`, `exam_templates`, `scoring_profiles`, `question_bank`, `attempts`), lalu menghapus database sementara itu — database aktif tidak tersentuh.
- Simpan juga salinan `.env` (termasuk kunci VAPID dan `CERT_HMAC_SECRET`) di password manager; tanpa itu backup database tidak cukup untuk memulihkan sesi, sertifikat, dan push.
- Restore manual ke database aktif:

```bash
docker compose -f docker-compose.prod.yml exec -T db \
  pg_restore -U toeflynk -d toeflynk --clean --if-exists < backup.dump
```

## 10. Update

```bash
cd /opt/toeflynk
git pull
docker compose -f docker-compose.prod.yml up -d --build
```

Migrasi baru diterapkan otomatis saat container start. Kalau migrasi gagal, container tidak akan naik — periksa `logs app`, perbaiki, lalu ulangi.

Setelah container sehat, jalankan smoke test API (health, login superadmin/owner/siswa demo, bank tipe soal baru, profil Marlins, domain kustom, latihan listening):

```bash
docker compose -f docker-compose.prod.yml exec app node dist/server/smoke-api.js
# atau di mesin dev/CI terhadap server lokal:
bun run smoke:api
```

Rollback cepat:

```bash
git checkout <commit-sebelumnya>
docker compose -f docker-compose.prod.yml up -d --build
```

> Migrasi tidak otomatis di-rollback. Untuk perubahan skema yang merusak, restore dari backup.

---

## Troubleshooting

| Gejala | Penyebab umum |
| --- | --- |
| `app` restart terus, log `ECONNREFUSED` | `db` belum healthy, atau `POSTGRES_PASSWORD` beda dengan volume lama |
| `502 Bad Gateway` | container `app` mati — `docker compose logs app` |
| Halaman tampil tapi CSS hilang | `dist/client` tidak ikut ter-build; jalankan ulang dengan `--build` |
| Link sertifikat/QR mengarah ke `localhost` | `PUBLIC_BASE_URL` belum diisi |
| Login selalu `429` | rate limiter aktif; tunggu 15 menit atau restart `app` untuk reset counter |
| Email tidak terkirim | `RESEND_API_KEY` kosong → cek log; kalau terisi, cek status domain di Resend |
| Upload gagal `413` | naikkan `MAX_UPLOAD_MB` **dan** `client_max_body_size` di `deploy/nginx.conf` |

### Reset rate limit

Counter disimpan di memori proses. Restart container:

```bash
docker compose -f docker-compose.prod.yml restart app
```

### Masuk ke database

```bash
docker compose -f docker-compose.prod.yml exec db psql -U toeflynk -d toeflynk
```

---

## Backup & restore database

Skrip tersedia di `scripts/backup-db.sh` dan `scripts/restore-db.sh` (memakai `docker exec` ke container `toeflynk-db`; sesuaikan `DB_CONTAINER`/`POSTGRES_*` bila nama container berbeda).

```bash
# backup manual (format custom + gzip, retensi default 14 hari)
./scripts/backup-db.sh /var/backups/toeflynk

# restore (PERINGATAN: menimpa data yang ada)
./scripts/restore-db.sh /var/backups/toeflynk/toeflynk-20261218-020000.dump.gz

# uji restore berkala ke database sementara (tidak menyentuh database aktif)
./scripts/verify-backup.sh
./scripts/verify-backup.sh /var/backups/toeflynk/toeflynk-20261218-020000.dump.gz
```

`scripts/verify-backup.sh` membuat (atau memakai) dump, memeriksa integritas gzip, memulihkannya ke database sementara di container yang sama, memastikan tabel inti (`tenants`, `users`, `exam_templates`, `scoring_profiles`, `question_bank`, `attempts`) ada, lalu menghapus database sementara itu. Jalankan minimal sebulan sekali dan setelah perubahan skema besar.

Contoh cron harian pukul 02.00:

```cron
0 2 * * * cd /opt/toeflynk && ./scripts/backup-db.sh /var/backups/toeflynk >> /var/log/toeflynk-backup.log 2>&1
```

Salin file backup ke luar server (off-site) minimal sekali sehari — backup yang hanya ada di server yang sama tidak melindungi dari kegagalan disk.

**Off-site otomatis** (pilih salah satu, set sebagai environment cron):

```bash
# Opsi A — rclone (mis. remote R2/S3 bernama "r2")
export BACKUP_RCLONE_REMOTE="r2:toeflynk-backup"

# Opsi B — AWS CLI (S3 atau R2 lewat endpoint S3-compatible)
export BACKUP_S3_BUCKET="toeflynk-backup"
export BACKUP_S3_ENDPOINT_URL="https://<ACCOUNT_ID>.r2.cloudflarestorage.com"   # kosongkan untuk AWS S3
```

Contoh cron dengan off-site + retensi 14 hari:

```cron
0 2 * * * cd /opt/toeflynk && BACKUP_RCLONE_REMOTE=r2:toeflynk-backup ./scripts/backup-db.sh /var/backups/toeflynk >> /var/log/toeflynk-backup.log 2>&1
```

Uji restore secara berkala di database terpisah (bukan produksi): `./scripts/restore-db.sh <file>`, lalu cek jumlah tenant/attempt dan login demo.

## Catatan skala

- **Rate limit & cache bersifat in-memory per proses.** Satu container `app` sudah cukup untuk skala awal. Jika menjalankan lebih dari satu instance/replika, pindahkan penyimpanan rate limit (dan worker berkala: sapuan order, retry email/webhook, pengingat) ke Redis atau jalankan worker di satu instance saja.
- **Backup** wajib sebelum migrasi besar; migrasi berjalan otomatis saat boot dan tidak di-rollback otomatis.
- **Email/WhatsApp**: isi `RESEND_API_KEY` dan (opsional) `WHATSAPP_GATEWAY_URL`/`WHATSAPP_GATEWAY_TOKEN` di produksi; tanpa itu pengiriman hanya masuk log dan `/api/health` melaporkan `mail: "console"` / `whatsapp: "console"`.

## Audio soal listening (Marlins)

Soal listening Marlins menyimpan teks yang diucapkan di `question_bank.extra_json` (`transcript` dan `prompt`); data ini diisi otomatis oleh `bun run db:marlins` dan aman dijalankan berulang. Saat peserta menjawab (ujian maupun latihan) hanya `prompt` yang tampil di layar — transcript tidak ditampilkan agar kemampuan menyimak tetap teruji. Transcript muncul setelah jawaban diperiksa di mode latihan dan selalu tersedia di halaman review.

Ada dua cara memutar audio:

1. **Berkas audio (disarankan untuk produksi).** Jalankan `bun run audio:listening` untuk membuat MP3 dari setiap transcript lewat endpoint text-to-speech yang kompatibel OpenAI, mengunggahnya ke R2 (bila `R2_*` terisi) atau folder uploads lokal, lalu mengisi `audio_url`:

```bash
TTS_API_URL=https://api.openai.com/v1/audio/speech \
TTS_API_KEY=sk-... \
TTS_MODEL=gpt-4o-mini-tts \
TTS_VOICE=alloy \
bun run audio:listening            # tambah --force untuk membuat ulang audio yang sudah ada
```

   Jalankan ulang setelah menambah soal listening baru; soal yang sudah punya `audio_url` dilewati. Di mode ujian audio hanya bisa diputar satu kali (`controlsList="nodownload noplaybackrate"`).

2. **Text-to-speech browser (fallback otomatis).** Bila `audio_url` kosong, tombol "Putar audio" membacakan transcript memakai `speechSynthesis` browser. Tanpa layanan eksternal dan tanpa biaya, tetapi kualitas suara bergantung pada browser/OS peserta; bila browser tidak mendukung, transcript ditampilkan sebagai gantinya.

## Domain kustom tenant (Cloudflare for SaaS)

Aplikasi mendukung domain kustom per tenant (mis. `ujian.lpkcerdas.id`). Tenant mengaturnya di **Pengaturan → Domain kustom** (`/:slug/admin/pengaturan`):

1. Isi hostname (tanpa `https://`), lalu simpan. Aplikasi membuat token verifikasi dan — bila Cloudflare for SaaS dikonfigurasi — mendaftarkan hostname ke zone.
2. Arahkan DNS: `CNAME ujian.lpkcerdas.id` ke `CUSTOM_DOMAIN_CNAME_TARGET` (mis. `cname.toeflynk.id`) dan/atau TXT `_toeflynk-verify.ujian.lpkcerdas.id` = `toeflynk-verify=<token>` (nilai token tampil di kartu Domain kustom).
3. Tekan **Verifikasi**. Status menjadi `active` bila hostname dan SSL sudah aktif di Cloudflare for SaaS, atau record TXT/CNAME terdeteksi.

Setelah aktif:

- `https://ujian.lpkcerdas.id/` dan path tenant (`/app`, `/admin`, `/masuk`, `/checkout`, …) diarahkan (302) ke `/<slug>/...`; `/<slug>/...`, API, aset statis, dan halaman global platform tetap dilayani.
- Host yang tidak terdaftar atau belum terverifikasi mendapat 404 untuk halaman HTML.
- Tautan email/notifikasi tenant memakai domain kustom (helper `tenantUrl`), dan tag canonical/OG memakai domain kustom.

Env opsional:

```ini
# Host tambahan yang dianggap domain platform (pisahkan koma)
PLATFORM_HOSTS=www.toeflynk.id
# Target CNAME Cloudflare for SaaS untuk verifikasi DNS
CUSTOM_DOMAIN_CNAME_TARGET=cname.toeflynk.id
# Integrasi Cloudflare for SaaS (opsional; tanpa ini verifikasi lewat TXT/CNAME)
CLOUDFLARE_API_TOKEN=...
CLOUDFLARE_ZONE_ID=...
```

Prasyarat Cloudflare for SaaS: aktifkan custom hostnames pada zone, arahkan fallback origin ke server aplikasi, dan buat API token dengan izin SSL/DNS custom hostnames (Zone → SSL and Certificates → Edit). Tanpa `CLOUDFLARE_*`, admin platform dapat membuat custom hostname manual di dashboard Cloudflare lalu verifikasi lewat TXT/CNAME. Pastikan reverse proxy meneruskan header `Host` asli dan `X-Forwarded-Proto: https`.

## Web Push (VAPID)

Web Push dipakai untuk pengumuman, balasan dukungan, dan pengingat jadwal ujian. Tanpa kunci VAPID, fitur dilewati diam-diam dan `/api/health` melaporkan `push: "off"`.

1. Generate pasangan kunci di mesin yang sama dengan aplikasi: `bun run push:keys`.
2. Salin hasilnya ke `.env` produksi (jangan di-commit):

```ini
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:support@toeflynk.id
```

3. Restart aplikasi, lalu cek `GET /api/health` → `"push":"configured"` dan `GET /api/push/key` mengembalikan `publicKey`.
4. Uji dari halaman `/keamanan`: aktifkan notifikasi browser, lalu kirim notifikasi uji. Pastikan service worker `/sw.js` terdaftar dan halaman dilayani lewat HTTPS (atau `localhost`) — browser menolak Push API di origin tidak aman.

Catatan: kunci produksi harus berbeda dari kunci lokal. Mengganti kunci membuat subscription lama tidak valid sampai pengguna mendaftar ulang.

## Penilaian esai berbantuan AI (opsional)

Saran skor esai memakai provider eksternal yang kompatibel. Tanpa konfigurasi, fitur nonaktif (tombol "Sarankan skor AI" mengembalikan HTTP 503) dan penilaian manual tetap berjalan seperti biasa. `/api/health` melaporkan `ai: "configured"` atau `ai: "off"`.

```ini
# off | openai-compatible | anthropic | gemini | ollama
AI_PROVIDER=openai-compatible
AI_API_KEY=sk-...
AI_MODEL=gpt-4o-mini
# Opsional: gateway/proxy sendiri, atau Ollama lokal (http://localhost:11434)
AI_BASE_URL=
```

- `openai-compatible` cocok untuk OpenAI, OpenRouter, Groq, vLLM, dan Ollama (`/v1`).
- `ollama` memakai API native `/api/chat` (default `http://localhost:11434`, model `llama3.1`, tanpa API key; base URL berakhiran `/v1` otomatis dirapikan). Cocok untuk server inferensi lokal tanpa data keluar.
- Env di atas adalah **fallback platform**. Setiap tenant dapat memakai kunci sendiri (BYOK) lewat **Pengaturan** di panel admin (`/:slug/admin/pengaturan` → kartu "Penilaian esai AI"): pilih provider, isi API key, model/base URL opsional, dan batas saran per bulan (0 = tanpa batas). Kunci tenant disimpan terenkripsi (AES-256-GCM, kunci turunan `SESSION_SECRET`) di tabel `tenant_ai_settings`, tidak pernah dikembalikan ke browser, dan audit tidak memuat nilainya. Mengganti `SESSION_SECRET` membuat kunci tenant lama tidak terbaca — minta tenant mengisi ulang.
- Tombol "Uji koneksi" mengirim satu contoh esai pendek dan tidak dihitung sebagai pemakaian. Batas bulanan dihitung dari event `ai_suggestion` dan mengembalikan HTTP 429 (`ai_limit_reached`) bila terlampaui.
- **Auto-grade esai (opsional, default mati)**: centang "Nilai esai otomatis dengan AI saat peserta mengumpulkan" di kartu Pengaturan. Saat peserta submit, esai bernilai AI di latar belakang (`gradedBy = 'ai'`, `scoreRaw = band × 10`), lalu skor total/status/sertifikat dihitung ulang. Bila AI gagal atau kuota bulanan habis, butir dibiarkan kosong dan tetap menunggu penilaian guru; jawaban yang sudah dinilai tidak ditimpa. Tercatat sebagai event `ai_auto_grade` + audit `attempt.ai_auto_grade`.
- **Laporan banding AI vs guru**: menu Analitik → pilih ujian → kartu "Saran AI vs nilai guru" (`GET /api/t/:slug/admin/analytics/ai-compare?examId=`) menampilkan jumlah saran, rata-rata selisih band absolut, persentase selisih ≤ 0,5 band, dan daftar butir dengan selisih terbesar. Pembanding adalah nilai akhir yang disimpan guru; jawaban yang masih dinilai AI dihitung terpisah.
- Provider hanya menerima stem soal, pembahasan/pedoman penilaian, dan teks jawaban peserta — tanpa nama/email peserta.
- Saran AI **tidak** mengubah nilai tersimpan. Guru tetap menekan "Beri nilai" untuk menyimpan; setiap saran dicatat di `attempt_events` (`ai_suggestion`) dan `audit_log` (`attempt.ai_suggest`).
- Restart aplikasi setelah mengubah env, lalu cek `GET /api/health`.

## Migrasi data dari Toeflynk lama (Next.js + Prisma)

Skrip `scripts/migrate-legacy.ts` memindahkan database lama (`User`, `SellerProfile`, `StudentAccount`, `Product`, `Order`, `QuestionBank`, `ExamSession/ExamAnswer/ExamResult`, dll.) ke model baru. Sumber dibaca lewat `LEGACY_DATABASE_URL`, tujuan memakai `DATABASE_URL`; seluruh proses berjalan dalam satu transaksi (gagal = rollback total).

```bash
# 1. Siapkan database tujuan kosong lalu terapkan migrasi skema
docker compose -f docker-compose.prod.yml exec db createdb -U toeflynk toeflynk_new   # atau database baru lainnya
DATABASE_URL=postgres://toeflynk:<pass>@127.0.0.1:5432/toeflynk_new bun run db:migrate

# 2. Uji dulu tanpa menulis (dry-run)
LEGACY_DATABASE_URL=postgres://postgres:<pass>@<host-lama>:5432/toeflynk \
DATABASE_URL=postgres://toeflynk:<pass>@127.0.0.1:5432/toeflynk_new \
bun run db:migrate-legacy -- --dry-run

# 3. Jalankan sungguhan
LEGACY_DATABASE_URL=... DATABASE_URL=... bun run db:migrate-legacy
```

Yang dipetakan: seller -> tenant (slug = username lama, tier & masa langganan ikut), student -> user + member `student`, 140 soal + 5 passage -> bank soal & template `TOEFL ITP — Format Lengkap (Bank Lama)` (50/40/50), produk `TOEFL_SIMULATION` -> exam + paket, order -> `orders` (+ `payments` bila ada uang masuk), kredit -> `entitlements`, sesi/ jawaban/ hasil -> `attempts` + `attempt_items` + `answers` + sertifikat. Password seller lama (bcrypt) tetap bisa dipakai login; siswa hasil migrasi memakai kata sandi acak sehingga masuk lewat **Lupa kata sandi**.

Yang tidak dimigrasi: produk non-simulasi (kursus/e-book/workshop/coaching), akun demo seed lama (`user1..4@toeflynk.com`), `PromoCodeCredit`, `Customer`, `Notification`, data analytics/view, dan HTML microsite. Tenant dengan slug yang sudah ada di tujuan akan menolak migrasi (gunakan database kosong).

### Kompatibilitas tautan verifikasi lama

Aplikasi lama mencetak QR/tautan sertifikat ke `https://<domain>/verify/<ExamResult.id>`. Migrasi kini mengisi tabel `legacy_verify_links` untuk setiap hasil lama (26 pada data produksi), dan aplikasi baru melayani rute `/verify/:id`:

- hasil lama yang punya sertifikat di aplikasi baru → redirect `302` ke `/v/<verify_code>`;
- hasil lama tanpa sertifikat → halaman arsip "Hasil Ujian Terverifikasi" (nama, ujian, skor, tanggal, penyelenggara);
- id tidak dikenal → halaman 404 "Hasil tidak ditemukan".

Jadi QR yang sudah tercetak tetap berfungsi setelah cutover tanpa konfigurasi tambahan. Uji setelah migrasi:

```bash
# ambil satu id lama yang punya & tanpa sertifikat
docker compose -f docker-compose.prod.yml exec db psql -U toeflynk -d toeflynk \
  -c "select old_result_id, verify_code from legacy_verify_links order by (verify_code is null) limit 5"
curl -i "https://<domain>/verify/<old_result_id>"      # 302 ke /v/<verify_code>, atau 200 halaman arsip
```

Catatan: path lama lain yang tidak punya padanan langsung (`/user/*`, `/student/*`, `/checkout/<orderId>`, `/product/<id>`) tidak dialihkan. `/login`, `/register`, `/forgot`, `/reset`, `/docs/api`, `/legal/*` sudah memakai path yang sama di aplikasi baru.

### Runbook cutover produksi (dari Toeflynk lama)

Lakukan di jam sepi. Prinsipnya: **database & container lama tidak diubah**, sehingga rollback cukup dengan mengembalikan DNS/nginx.

1. **Backup** DB lama (`pg_dump`) dan simpan di luar server; catat jumlah baris `Order`, `ExamSession`, `ExamResult`, `StudentExamCredit`.
2. **Siapkan stack baru** di database kosong (`docker-compose.prod.yml`, volume & project terpisah dari stack lama), isi `.env` produksi:
   `NODE_ENV=production`, `PUBLIC_BASE_URL=https://toeflynk.com`, `POSTGRES_PASSWORD`, `SESSION_SECRET`, `CERT_HMAC_SECRET` (acak), `PAYMENT_PROVIDER=midtrans|xendit` + kunci produksi, `RESEND_API_KEY` + `MAIL_FROM` domain terverifikasi, `R2_*`, `VAPID_*`, `TRUST_PROXY=true`.
   Jangan pakai `PAYMENT_PROVIDER=mock`; `bun run preflight` harus 0 gagal.
3. **Migrasi**:
   ```bash
   DATABASE_URL=... bun run db:migrate
   LEGACY_DATABASE_URL=... DATABASE_URL=... bun run db:migrate-legacy -- --dry-run
   LEGACY_DATABASE_URL=... DATABASE_URL=... bun run db:migrate-legacy
   ```
   Cocokkan ringkasan dengan data lama (contoh data 2027-01: 7 tenant, 28 user, 26 attempt, 3640 jawaban, 3 sertifikat, 26 tautan verifikasi). `legacy_verify_links` harus berisi semua hasil lama.
4. **Verifikasi sebelum DNS dipindah** (pakai `Host: toeflynk.com` ke port app baru, atau domain staging):
   - `bun run preflight` dan `bun run smoke:api` (atau `curl /api/health`);
   - login seller lama dengan password lama, login siswa lewat **Lupa kata sandi** (pastikan email sungguhan masuk);
   - satu siklus ujian penuh: mulai → jawab → submit → skor → review → sertifikat → `/v/<kode>` dan `/verify/<id lama>`;
   - checkout paket dengan pembayaran produksi (nominal kecil) sampai callback masuk;
   - pastikan `MAIL_FROM`/Resend dan callback Midtrans/Xendit memakai domain baru.
5. **Switch traffic**: arahkan nginx/DNS `toeflynk.com` + `www` ke stack baru. Jangan matikan stack lama.
6. **Masa transisi 1–2 minggu**: biarkan `toeflynk-app` lama hidup di `127.0.0.1:3000` untuk rollback. Putuskan nasib 9 order `PENDING` lama (biarkan kedaluwarsa atau hubungi pembeli); order baru sudah masuk ke database baru.
7. **Rollback**: kembalikan nginx/DNS ke `127.0.0.1:3000`. Data yang masuk ke database baru selama cutover tidak ikut kembali — catat order/attempt baru bila perlu dimigrasi ulang manual.
8. **Setelah stabil**: arsipkan dump DB lama, hentikan container lama, dan perbarui `PUBLIC_BASE_URL`/callback bila domain berubah.

### Peralatan cutover otomatis

Langkah di atas sudah dibungkus jadi skrip + compose terpisah (tanpa nginx container — host nginx yang sudah ada tetap jadi reverse proxy):

| File | Isi |
| --- | --- |
| `docker-compose.cutover.yml` | Stack baru: `db` (postgres:18, hanya internal) + `app` (bind `127.0.0.1:3002`), project `toeflynk-new`, volume `toeflynk_new_*` terpisah dari stack lama |
| `deploy/nginx/toeflynk-new.conf.example` | Server block host nginx untuk `toeflynk.com`/`www` → `127.0.0.1:3002`, sertifikat Cloudflare Origin yang sudah ada, real_ip CF, gzip, cache `/assets/` |
| `scripts/cutover.sh` | Backup DB lama → restore dump sebagai `toeflynk_legacy` di Postgres baru → `cli.js migrate` → `migrate-legacy.js` → start app → health + preflight + pembandingan jumlah baris → checklist uji manual |
| `scripts/rollback.sh` | Stop stack baru, start kembali `toeflynk-app/db/redis` lama, instruksi nginx kembali ke 3000 |

Urutan eksekusi di VPS (dari root repo):

```bash
cp .env.example .env && $EDITOR .env      # POSTGRES_PASSWORD, SESSION_SECRET, CERT_HMAC_SECRET,
                                          # PUBLIC_BASE_URL=https://toeflynk.com, kunci Midtrans/Resend/R2/VAPID
./scripts/cutover.sh --dry-run            # migrasi data diuji tanpa menulis, app tidak distart
./scripts/cutover.sh                      # migrasi penuh; app baru hidup di 127.0.0.1:3002,
                                          # traffic lama di 3000 BELUM dipindah
# … jalankan checklist uji yang dicetak skrip (login, siklus ujian, /verify, checkout) …
./scripts/cutover.sh --stop-old           # pindah traffic: pasang server block baru + stop stack lama
```

- Skrip tidak pernah menghapus container/volume lama; `--stop-old` hanya `docker stop`. Rollback kapan pun: `./scripts/rollback.sh` (data baru di volume `toeflynk_new_*` tetap utuh).
- Dump lama otomatis dibuat ke `/var/backups/toeflynk-cutover/` (atur lewat `CUTOVER_BACKUP_DIR`) — **salin ke luar server** sebelum lanjut.
- `PAYMENT_PROVIDER=mock` ditolak skrip sebagai pengaman; env di `.env` yang kosong menyebabkan exit sebelum ada perubahan apa pun.
- Jumlah baris sebelum/sesudah (`User`, `Order`, `ExamSession`, `ExamResult`, `StudentExamCredit` vs `users`, `orders`, `attempts`, `legacy_verify_links`) dicetak dan disimpan di `$BACKUP_DIR/old-counts-*.txt` untuk dicocokkan.
- Server block nginx sengaja disiapkan sebelum cutover: pasang di `sites-available` saja dulu, tukar symlink hanya saat langkah `--stop-old` (atau manual), sehingga rollback nginx = tukar symlink balik.

Yang perlu dikomunikasikan ke seller/siswa: siswa memakai **Lupa kata sandi** (password lama tidak dimigrasi), alamat panel berubah dari `/user` & `/student` menjadi `/<slug>/admin` & `/<slug>/app`, serta produk non-simulasi (kursus/e-book/workshop/coaching) tidak ikut dimigrasi.

## SEO & Blog (platform dan tenant)

Migrasi `0023_p13_blog.sql` menambah tabel `blog_posts`. Satu tabel dipakai dua level: `tenant_id` kosong = blog platform (`toeflynk.com/blog`, dikelola superadmin), `tenant_id` terisi = blog tenant (`/<slug>/blog`, dikelola reseller). Slug unik per (scope, bahasa), jadi artikel Indonesia dan Inggris boleh memakai slug yang sama untuk pasangan hreflang.

**Rekomendasi bahasa (SEO):** tulis artikel utama dalam **Bahasa Indonesia** (pasar utama, kata kunci seperti "TOEFL ITP", "TOEIC", "IELTS"), lalu buat versi **English dengan slug yang sama** bila topiknya layak dilayani pasar internasional. Setiap artikel satu bahasa; bila keduanya terbit, halaman otomatis memancarkan `hreflang` id/en/x-default. Jangan menaruh dua bahasa dalam satu artikel.

### URL publik (server-rendered, tanpa JS)

| Halaman | Platform | Tenant |
| --- | --- | --- |
| Daftar | `/blog`, `/en/blog` | `/<slug>/blog`, `/<slug>/en/blog` |
| Artikel | `/blog/<slug>`, `/en/blog/<slug>` | `/<slug>/blog/<slug>`, `/<slug>/en/blog/<slug>` |
| Kategori | `/blog/kategori/<slug-kategori>` | `/<slug>/blog/kategori/<slug-kategori>` |
| RSS | `/blog/rss.xml` | `/<slug>/blog/rss.xml` |

- Konten Markdown dirender di server dengan HTML di-escape lebih dulu dan URL divalidasi (`javascript:` ditolak). Didukung: `##` subjudul, paragraf, `**tebal**`, `*miring*`, `` `kode` ``, daftar `-`/`1.`, kutipan `>`, `---`, blok kode ```, tautan, gambar.
- Setiap artikel memuat canonical, OG/Twitter, `article:published_time`/`modified_time`, JSON-LD `BlogPosting` + `BreadcrumbList`. Daftar memuat JSON-LD `Blog` + breadcrumb. Beranda platform memuat `Organization` + `WebSite`; halaman tenant `EducationalOrganization`.
- Draf dan artikel tidak dikenal mengembalikan 404; kategori kosong 404 (menghindari thin content). Halaman blog memakai `<meta name="robots" content="noindex">` hanya pada 404.
- Domain kustom tenant: `/blog` dan `/en/blog` dialihkan ke `/<slug>/blog` dan `/<slug>/en/blog`.

### Sitemap & robots

- `/sitemap.xml` — sitemap index: `/sitemap-pages.xml` + `/<slug>/sitemap.xml` untuk setiap tenant berstatus `active`.
- `/sitemap-pages.xml` — beranda platform, daftar blog (id + en bila ada artikel EN), semua artikel platform yang terbit (dengan `lastmod`).
- `/<slug>/sitemap.xml` — halaman tenant + daftar blog + artikel tenant yang terbit.
- `/robots.txt` — mengizinkan `/`, menolak `/admin`, `/app/`, `/api/`, `/v/`, `/verify/`, `/checkout`, `/status-pesanan` (termasuk versi ber-slug), serta menunjuk `Sitemap: <base>/sitemap.xml`.
- Setelah cutover, daftarkan `https://toeflynk.com/sitemap.xml` di Google Search Console.

### Konten awal (seed artikel)

Delapan artikel platform (6 Bahasa Indonesia + 2 versi English dengan slug sama untuk pasangan hreflang) tersedia sebagai data seed idempoten: `bun run db:blog` (atau otomatis ikut `bun run db:seed`). Artikel yang sudah ada **tidak ditimpa** — edit manual di panel admin aman dari seed ulang. Isi: perbedaan TOEFL ITP/iBT/TOEIC, struktur tes ITP, cara menghitung skor, tips skor 500 untuk melamar kerja, manfaat simulasi ujian, dan panduan IELTS pemula — semuanya saling bertaut dengan tautan internal.

```bash
# di server produksi (setelah cutover, kalau mau mulai dengan konten)
docker compose -f docker-compose.prod.yml exec app node dist/server/db/cli.js blog
```

### Panel admin

- Superadmin: menu **Blog** di `/admin/blog` (API `GET/POST/PATCH/DELETE /api/admin/blog`, unggah sampul lewat `/api/admin/uploads`).
- Reseller: menu **Blog** di `/<slug>/admin/blog` (API `GET/POST/PATCH/DELETE /api/t/<slug>/admin/blog`, unggah sampul lewat `/api/t/<slug>/admin/uploads`).
- Field: judul, slug (otomatis dari judul), bahasa, kategori, tag, penulis, ringkasan, isi Markdown, gambar sampul, status draf/terbit, tanggal terbit, judul & deskripsi SEO (dengan penghitung panjang ideal 30–60 / 70–160 karakter), URL kanonis, OG image.
- Semua aksi tulis tercatat di `audit_log` (`blog.create`, `blog.update`, `blog.delete`). Ringkasan otomatis dibuat dari isi bila dikosongkan; waktu baca dihitung dari jumlah kata.

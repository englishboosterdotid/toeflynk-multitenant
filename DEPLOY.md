# Deploy Toeflynk

Runbook untuk menjalankan Toeflynk di satu VPS. Stack: **Postgres 16 + Node 22 + nginx**, semuanya lewat Docker Compose.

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

Database adalah satu-satunya state yang tidak bisa direkonstruksi.

```bash
# /etc/cron.d/toeflynk-backup
30 2 * * * root docker compose -f /opt/toeflynk/docker-compose.prod.yml exec -T db \
  pg_dump -U toeflynk -Fc toeflynk > /var/backups/toeflynk-$(date +\%F).dump
```

Simpan di luar server (S3/R2/B2). Uji restore secara berkala:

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

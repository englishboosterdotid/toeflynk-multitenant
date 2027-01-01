#!/usr/bin/env bash
# Rollback cutover: kembalikan traffic ke aplikasi lama.
#
# Yang dilakukan:
#   1. Hentikan stack baru (toeflynk-new) — data di volume toeflynk_new_* AMAN.
#   2. Start container lama (toeflynk-app, toeflynk-db, toeflynk-redis).
#   3. Cetak instruksi pengembalian nginx ke 127.0.0.1:3000.
#
# Pemakaian: ./scripts/rollback.sh
set -euo pipefail

COMPOSE="docker compose -p toeflynk-new -f docker-compose.cutover.yml"

echo "==> Hentikan stack baru (volume & data baru tetap utuh)"
$COMPOSE stop app db 2>/dev/null || true

echo "==> Start stack lama"
for c in toeflynk-db toeflynk-redis toeflynk-app; do
  docker start "$c" 2>/dev/null && echo "✓ $c" || echo "⚠ $c tidak ditemukan / sudah jalan"
done

echo "==> Tunggu app lama sehat di 127.0.0.1:3000"
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:3000/api/health" >/dev/null 2>&1; then break; fi
  [ "$i" = 30 ] && echo "⚠ app lama belum merespons — cek: docker logs toeflynk-app" >&2
  sleep 2
done
curl -fsS "http://127.0.0.1:3000/api/health" 2>/dev/null || true; echo

cat <<'NGINX'
==> Langkah terakhir (manual): kembalikan nginx ke aplikasi lama.

  sudo rm -f /etc/nginx/sites-enabled/toeflynk-new
  sudo ln -sf /etc/nginx/sites-available/toeflynk-old /etc/nginx/sites-enabled/toeflynk
  sudo nginx -t && sudo systemctl reload nginx

  (sesuaikan dengan nama file server block lama di server Anda)

Pastikan:  curl -I https://toeflynk.com/api/health

Catatan data:
  - Data yang masuk ke database BARU selama masa cutover (order/attempt baru)
    tidak ikut kembali. Catat dulu bila perlu dimigrasikan ulang manual:
    docker compose -p toeflynk-new -f docker-compose.cutover.yml exec db \
      psql -U toeflynk -d toeflynk -c 'select id, status, created_at from orders order by created_at desc limit 20'
  - Stack baru tidak dihapus; start ulang kapan saja dengan:
    docker compose -p toeflynk-new -f docker-compose.cutover.yml up -d
NGINX

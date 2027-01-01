#!/usr/bin/env bash
# Cutover produksi dari Toeflynk lama ke aplikasi baru — satu skrip, langkah berurutan.
#
# Pemakaian (di VPS, di root repo /opt/toeflynk):
#   cp .env.example .env && $EDITOR .env        # POSTGRES_PASSWORD, SESSION_SECRET, dll.
#   ./scripts/cutover.sh --dry-run              # uji migrasi tanpa menulis, tanpa start app
#   ./scripts/cutover.sh                        # migrasi penuh + start app di 127.0.0.1:3002
#   ./scripts/cutover.sh --stop-old             # sama, lalu hentikan stack lama (setelah yakin)
#
# Prinsip: container & data lama TIDAK diubah. Rollback: ./scripts/rollback.sh.
# Runbook lengkap: bagian "Runbook cutover produksi" di DEPLOY.md.
set -euo pipefail

cd "$(dirname "$0")/.."

DRY_RUN=0
STOP_OLD=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --stop-old) STOP_OLD=1 ;;
    *) echo "Flag tidak dikenal: $arg (pakai --dry-run / --stop-old)" >&2; exit 2 ;;
  esac
done

# --- Konfigurasi -------------------------------------------------------------
COMPOSE="docker compose -p toeflynk-new -f docker-compose.cutover.yml"
OLD_CONTAINER="${OLD_DB_CONTAINER:-toeflynk-db}"      # container Postgres lama
OLD_DB_USER="${OLD_DB_USER:-postgres}"                 # user di stack lama
OLD_DB_NAME="${OLD_DB_NAME:-toeflynk}"
NEW_USER="${POSTGRES_USER:-toeflynk}"
NEW_DB="${POSTGRES_DB:-toeflynk}"
LEGACY_DB="toeflynk_legacy"                            # nama DB restore dump lama
BACKUP_DIR="${CUTOVER_BACKUP_DIR:-/var/backups/toeflynk-cutover}"
HEALTH_URL="http://127.0.0.1:3002/api/health"

# --- Prasyarat ---------------------------------------------------------------
[ -f .env ] || { echo "✗ .env tidak ada — salin .env.example lalu isi (POSTGRES_PASSWORD, SESSION_SECRET, CERT_HMAC_SECRET, PUBLIC_BASE_URL, kunci pembayaran/email)." >&2; exit 1; }
# Baca per kunci (bukan `source`) supaya nilai ber-spasi seperti MAIL_FROM tidak memecah shell.
envget() { grep -E "^$1=" .env | tail -1 | cut -d= -f2-; }
POSTGRES_PASSWORD="$(envget POSTGRES_PASSWORD)"
SESSION_SECRET="$(envget SESSION_SECRET)"
CERT_HMAC_SECRET="$(envget CERT_HMAC_SECRET)"
PUBLIC_BASE_URL="$(envget PUBLIC_BASE_URL)"
PAYMENT_PROVIDER="$(envget PAYMENT_PROVIDER)"
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD wajib di .env}"
: "${SESSION_SECRET:?SESSION_SECRET wajib di .env}"
: "${CERT_HMAC_SECRET:?CERT_HMAC_SECRET wajib di .env}"
: "${PUBLIC_BASE_URL:?PUBLIC_BASE_URL wajib di .env}"

if [ "${PAYMENT_PROVIDER:-mock}" = "mock" ]; then
  echo "✗ PAYMENT_PROVIDER=mock — jangan cutover produksi dengan pembayaran simulasi." >&2
  exit 1
fi

docker exec "$OLD_CONTAINER" pg_isready -U "$OLD_DB_USER" >/dev/null 2>&1 \
  || { echo "✗ Container DB lama '$OLD_CONTAINER' tidak terjangkau." >&2; exit 1; }

step() { printf '\n\033[1;34m==> %s\033[0m\n' "$1"; }

# --- 1. Backup DB lama -------------------------------------------------------
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
DUMP="$BACKUP_DIR/toeflynk-legacy-$STAMP.dump.gz"
step "1/7 Backup database lama → $DUMP"
docker exec "$OLD_CONTAINER" pg_dump -U "$OLD_DB_USER" -d "$OLD_DB_NAME" -Fc | gzip -9 > "$DUMP"
echo "✓ $(du -h "$DUMP" | cut -f1). SALIN file ini ke luar server sebelum lanjut."

step "   Jumlah baris awal di DB lama (untuk pembandingan akhir)"
OLD_COUNTS_SQL='
  select $$User$$, count(*) from "User"
  union all select $$StudentAccount$$, count(*) from "StudentAccount"
  union all select $$Order$$, count(*) from "Order"
  union all select $$ExamSession$$, count(*) from "ExamSession"
  union all select $$ExamResult$$, count(*) from "ExamResult"
  union all select $$StudentExamCredit$$, count(*) from "StudentExamCredit"'
docker exec "$OLD_CONTAINER" psql -U "$OLD_DB_USER" -d "$OLD_DB_NAME" -t -A -F' | ' \
  -c "$OLD_COUNTS_SQL" | tee "$BACKUP_DIR/old-counts-$STAMP.txt"

# --- 2. Postgres baru --------------------------------------------------------
step "2/7 Start Postgres baru (postgres:18, project toeflynk-new)"
$COMPOSE up -d db
$COMPOSE exec -T db sh -c 'until pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; do sleep 1; done'
echo "✓ db healthy"

# --- 3. Restore dump lama sebagai toeflynk_legacy ----------------------------
step "3/7 Restore dump lama ke database $LEGACY_DB (di Postgres baru)"
$COMPOSE exec -T db psql -U "$NEW_USER" -d postgres -c "CREATE DATABASE $LEGACY_DB OWNER $NEW_USER"
gunzip -c "$DUMP" | $COMPOSE exec -T db pg_restore -U "$NEW_USER" -d "$LEGACY_DB" --no-owner --no-privileges
echo "✓ restore selesai"

# --- 4. Migrasi skema aplikasi baru ------------------------------------------
step "4/7 Terapkan migrasi skema aplikasi baru (cli.js migrate)"
$COMPOSE run --rm app node dist/server/db/cli.js migrate
echo "✓ skema siap"

# --- 5. Migrasi data legacy ---------------------------------------------------
LEGACY_URL="postgres://$NEW_USER:$POSTGRES_PASSWORD@db:5432/$LEGACY_DB"
step "5/7 Migrasi data legacy$([ $DRY_RUN -eq 1 ] && echo ' (DRY-RUN — tidak menulis)')"
$COMPOSE run --rm -e LEGACY_DATABASE_URL="$LEGACY_URL" app node dist/server/migrate-legacy.js $([ $DRY_RUN -eq 1 ] && echo --dry-run)

if [ $DRY_RUN -eq 1 ]; then
  printf '\n%s\n' "\033[1;32mDry-run selesai tanpa menulis data.\033[0m"
  echo "Lanjut cutover sungguhan:  ./scripts/cutover.sh"
  exit 0
fi

# --- 6. Start aplikasi baru + health ------------------------------------------
step "6/7 Start aplikasi baru (127.0.0.1:3002) dan tunggu sehat"
$COMPOSE up -d app
for i in $(seq 1 60); do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then break; fi
  [ "$i" = 60 ] && { echo "✗ app tidak sehat — cek: $COMPOSE logs app" >&2; exit 1; }
  sleep 2
done
curl -fsS "$HEALTH_URL"; echo " ← /api/health OK"

step "   Preflight (kredensial, TRUST_PROXY, domain kustom, migrasi tertenda)"
$COMPOSE run --rm app node dist/server/preflight.js

step "   Jumlah baris di DB baru (bandingkan dengan output 1/7)"
NEW_COUNTS_SQL='
  select $$users (seller+admin)$$, count(*) from users
  union all select $$orders$$, count(*) from orders
  union all select $$attempts$$, count(*) from attempts
  union all select $$legacy_verify_links$$, count(*) from legacy_verify_links'
$COMPOSE exec -T db psql -U "$NEW_USER" -d "$NEW_DB" -t -A -F' | ' \
  -c "$NEW_COUNTS_SQL"

# --- 7. Checklist manual -------------------------------------------------------
printf '\n%s\n' "\033[1;32m✓ Stack baru hidup di 127.0.0.1:3002 (traffic lama BELUM dipindah).\033[0m"
cat <<'CHECKLIST'
Sebelum pindah traffic (uji via: curl -H 'Host: toeflynk.com' http://127.0.0.1:3002/...):

  [ ] Login seller lama dengan password lama
  [ ] Login siswa via "Lupa kata sandi" (email masuk sungguhan)
  [ ] Satu siklus ujian: mulai → jawab → submit → skor → review → sertifikat
  [ ] /verify/<id-lama> → 302 ke /v/<kode> (atau halaman arsip)
  [ ] Checkout produksi nominal kecil sampai callback Midtrans/Xendit masuk
  [ ] Pasang server block baru (deploy/nginx/toeflynk-new.conf.example):
        sudo cp deploy/nginx/toeflynk-new.conf.example /etc/nginx/sites-available/toeflynk-new
        # sesuai komentar di file: tukar symlink, nginx -t, reload
  [ ] curl -I https://toeflynk.com/api/health → {"ok":true,...}

Pindah traffic sekarang? Jalankan ulang dengan --stop-old:
  ./scripts/cutover.sh --stop-old      # menghentikan container lama (tidak menghapus)

Rollback kapan saja: ./scripts/rollback.sh
CHECKLIST

if [ $STOP_OLD -eq 1 ]; then
  step "8/8 Menghentikan stack lama (dihentikan, TIDAK dihapus — masih bisa docker start)"
  docker stop toeflynk-app toeflynk-db toeflynk-redis
  echo "✓ Container lama berhenti. Rollback tetap bisa: ./scripts/rollback.sh"
fi

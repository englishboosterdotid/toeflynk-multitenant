#!/usr/bin/env bash
# Uji restore (restore drill) tanpa menyentuh database aktif.
# Membuat atau memakai file dump, memulihkannya ke database sementara di container
# Postgres yang sama, memeriksa tabel inti, lalu menghapus database sementara.
#
# Pemakaian:
#   ./scripts/verify-backup.sh                         # buat backup baru lalu uji restore
#   ./scripts/verify-backup.sh backups/toeflynk-...gz  # uji file backup tertentu
set -euo pipefail

CONTAINER="${DB_CONTAINER:-toeflynk-db}"
DB_USER="${POSTGRES_USER:-toeflynk}"
DB_NAME="${POSTGRES_DB:-toeflynk}"
TMP_DIR="${TMPDIR:-/tmp}"
FILE="${1:-}"
TEMP_DB="toeflynk_restore_check_$$"

cleanup() {
  docker exec "$CONTAINER" dropdb -U "$DB_USER" --if-exists "$TEMP_DB" >/dev/null 2>&1 || true
}
trap cleanup EXIT

if [ -z "$FILE" ]; then
  FILE="$TMP_DIR/toeflynk-verify-$(date +%Y%m%d-%H%M%S).dump.gz"
  echo "→ membuat backup baru: $FILE"
  docker exec "$CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc | gzip -9 > "$FILE"
else
  [ -f "$FILE" ] || { echo "File tidak ditemukan: $FILE" >&2; exit 1; }
  echo "→ memakai backup: $FILE"
fi

echo "→ memeriksa integritas arsip"
gzip -t "$FILE"

echo "→ membuat database sementara $TEMP_DB"
docker exec "$CONTAINER" createdb -U "$DB_USER" "$TEMP_DB"

echo "→ restore ke $TEMP_DB"
gunzip -c "$FILE" | docker exec -i "$CONTAINER" pg_restore -U "$DB_USER" -d "$TEMP_DB" --no-owner --exit-on-error

echo "→ memeriksa tabel inti"
for table in tenants users exam_templates scoring_profiles question_bank attempts; do
  exists=$(docker exec "$CONTAINER" psql -U "$DB_USER" -d "$TEMP_DB" -Atc \
    "select to_regclass('public.$table') is not null" 2>/dev/null || true)
  if [ "$exists" != "t" ]; then
    echo "✗ tabel $table tidak ditemukan setelah restore" >&2
    exit 1
  fi
done

summary=$(docker exec "$CONTAINER" psql -U "$DB_USER" -d "$TEMP_DB" -Atc \
  "select 'tenants='||(select count(*) from tenants)||' users='||(select count(*) from users)||' templates='||(select count(*) from exam_templates)||' questions='||(select count(*) from question_bank)||' attempts='||(select count(*) from attempts)")
echo "✓ restore drill berhasil: $summary"

if [ -z "${1:-}" ]; then
  rm -f "$FILE"
fi

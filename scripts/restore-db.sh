#!/usr/bin/env bash
# Restore backup Toeflynk ke container Postgres.
# PERINGATAN: menimpa data yang ada (pg_restore --clean --if-exists).
# Pemakaian: ./scripts/restore-db.sh backups/toeflynk-YYYYmmdd-HHMMSS.dump.gz
set -euo pipefail

FILE="${1:?Pemakaian: ./scripts/restore-db.sh backups/toeflynk-YYYYmmdd-HHMMSS.dump.gz}"
CONTAINER="${DB_CONTAINER:-toeflynk-db}"
DB_USER="${POSTGRES_USER:-toeflynk}"
DB_NAME="${POSTGRES_DB:-toeflynk}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"

[ -f "$FILE" ] || { echo "File tidak ditemukan: $FILE" >&2; exit 1; }

echo "Menghentikan app (jika berjalan lewat compose)…"
docker compose -f "$COMPOSE_FILE" stop app >/dev/null 2>&1 || true

echo "Restore $FILE → $DB_NAME …"
gunzip -c "$FILE" | docker exec -i "$CONTAINER" pg_restore -U "$DB_USER" -d "$DB_NAME" --clean --if-exists --no-owner

echo "Menjalankan app kembali…"
docker compose -f "$COMPOSE_FILE" start app >/dev/null 2>&1 || true

echo "✓ restore selesai. Bila perlu, jalankan migrasi:"
echo "  docker compose -f $COMPOSE_FILE exec app node dist/server/db/cli.js migrate"

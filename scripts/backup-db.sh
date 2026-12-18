#!/usr/bin/env bash
# Backup database Postgres Toeflynk (format custom + gzip).
# Pemakaian: ./scripts/backup-db.sh [direktori_backup]
# Contoh cron harian 02.00: 0 2 * * * cd /opt/toeflynk && ./scripts/backup-db.sh /var/backups/toeflynk >> /var/log/toeflynk-backup.log 2>&1
set -euo pipefail

BACKUP_DIR="${1:-backups}"
CONTAINER="${DB_CONTAINER:-toeflynk-db}"
DB_USER="${POSTGRES_USER:-toeflynk}"
DB_NAME="${POSTGRES_DB:-toeflynk}"
RETAIN_DAYS="${BACKUP_RETAIN_DAYS:-14}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="$BACKUP_DIR/toeflynk-$STAMP.dump.gz"

# pg_dump dijalankan di dalam container supaya versi klien cocok dengan server.
docker exec "$CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc | gzip -9 > "$FILE"
echo "✓ backup: $FILE ($(du -h "$FILE" | cut -f1))"

# Hapus backup yang lebih tua dari RETAIN_DAYS hari.
find "$BACKUP_DIR" -name 'toeflynk-*.dump.gz' -type f -mtime +"$RETAIN_DAYS" -print -delete

# Opsional: salin ke penyimpanan objek (rclone/aws) bila tersedia.
# if command -v rclone >/dev/null 2>&1 && [ -n "${R2_REMOTE:-}" ]; then
#   rclone copy "$FILE" "$R2_REMOTE"
# fi

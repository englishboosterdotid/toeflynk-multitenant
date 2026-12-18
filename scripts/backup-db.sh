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

# Salin ke penyimpanan objek (off-site). Pilih salah satu:
#   BACKUP_RCLONE_REMOTE=r2:toeflynk-backup   (butuh rclone terkonfigurasi)
#   BACKUP_S3_BUCKET=toeflynk-backup          (butuh aws cli; opsional BACKUP_S3_ENDPOINT_URL untuk R2)
if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
  if command -v rclone >/dev/null 2>&1; then
    rclone copy "$FILE" "$BACKUP_RCLONE_REMOTE" && echo "✓ off-site (rclone): $BACKUP_RCLONE_REMOTE"
  else
    echo "⚠ BACKUP_RCLONE_REMOTE diisi tetapi rclone tidak ditemukan; upload off-site dilewati" >&2
  fi
elif [ -n "${BACKUP_S3_BUCKET:-}" ]; then
  if command -v aws >/dev/null 2>&1; then
    if [ -n "${BACKUP_S3_ENDPOINT_URL:-}" ]; then
      aws --endpoint-url "$BACKUP_S3_ENDPOINT_URL" s3 cp "$FILE" "s3://$BACKUP_S3_BUCKET/" >/dev/null
    else
      aws s3 cp "$FILE" "s3://$BACKUP_S3_BUCKET/" >/dev/null
    fi
    echo "✓ off-site (s3): s3://$BACKUP_S3_BUCKET/"
  else
    echo "⚠ BACKUP_S3_BUCKET diisi tetapi aws cli tidak ditemukan; upload off-site dilewati" >&2
  fi
else
  echo "ℹ upload off-site dilewati (set BACKUP_RCLONE_REMOTE atau BACKUP_S3_BUCKET untuk mengaktifkan)"
fi

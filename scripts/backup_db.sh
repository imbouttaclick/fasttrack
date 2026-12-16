#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./backups}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/fasttrack_${STAMP}.sql"

docker compose exec -T db pg_dump -U "${DB_USER:-fasttrack_user}" "${DB_NAME:-fasttrack_db}" > "$OUT_FILE"
echo "Backup saved to $OUT_FILE"

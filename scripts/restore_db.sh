#!/usr/bin/env bash
set -euo pipefail

IN_FILE="${1:-}"
if [ -z "$IN_FILE" ] || [ ! -f "$IN_FILE" ]; then
  echo "Usage: $0 <path-to-backup.sql>" >&2
  exit 1
fi

docker compose exec -T db psql -U "${DB_USER:-fasttrack_user}" -d "${DB_NAME:-fasttrack_db}" < "$IN_FILE"
echo "Restore completed from $IN_FILE"

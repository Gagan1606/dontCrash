#!/bin/sh
set -eu

: "${DATABASE_URL:?Set DATABASE_URL to a new, empty disposable database}"
backup_file=${1:?Usage: DATABASE_URL=... postgres-restore-disposable.sh backup.dump}
if [ ! -f "$backup_file" ]; then
  printf 'Backup file does not exist: %s\n' "$backup_file" >&2
  exit 2
fi

table_count=$(psql "$DATABASE_URL" -X -A -t -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
if [ "$table_count" != 0 ]; then
  printf 'Refusing to restore: target database is not empty (%s public tables).\n' "$table_count" >&2
  exit 3
fi

pg_restore --no-owner --exit-on-error --dbname="$DATABASE_URL" "$backup_file"
user_count=$(psql "$DATABASE_URL" -X -A -t -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM users')
if [ "$user_count" -lt 1 ]; then
  printf 'Restore verification failed: no users found.\n' >&2
  exit 4
fi
printf 'Restore verified: %s users found in the disposable database.\n' "$user_count"

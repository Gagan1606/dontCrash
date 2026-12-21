#!/bin/sh
set -eu

: "${DATABASE_URL:?Set DATABASE_URL to the database to back up}"
backup_dir=${BACKUP_DIR:-./backups}
umask 077
mkdir -p "$backup_dir"
chmod 700 "$backup_dir"
timestamp=$(date -u '+%Y%m%dT%H%M%SZ')
backup_file="$backup_dir/dontcrash-$timestamp.dump"
pg_dump --format=custom --no-owner --file="$backup_file" "$DATABASE_URL"
chmod 600 "$backup_file"
printf '%s\n' "$backup_file"

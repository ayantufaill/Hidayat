#!/bin/sh
# Nightly database backup for Hidayat (self-hosted Supabase).
#
# What it does
#   1. pg_dump of the public, auth and storage schemas (all fatwas, courses,
#      students, enrolments, payments, user accounts, file metadata) into one
#      compressed file.
#   2. Checks the file can be read back (pg_restore --list) and writes a
#      SHA-256 checksum next to it.
#   3. Optionally copies it off the server (Cloudflare R2 or any rclone
#      remote), so losing the VPS does not lose the backups.
#   4. Deletes backups older than KEEP_DAYS, locally and on the remote.
#
# Uploaded files themselves (course-media bucket) live on the server's disk,
# not in the database: sync that folder separately with
#   rclone sync /path/to/supabase/volumes/storage "$BACKUP_REMOTE/storage"
#
# Settings (environment variables; keep them in a root-only file such as
# /etc/hidayat-backup.env, never in this repository):
#   DATABASE_URL    required  postgres://user:password@host:5432/postgres
#   BACKUP_DIR      optional  default /var/backups/hidayat
#   KEEP_DAYS       optional  default 14
#   BACKUP_REMOTE   optional  rclone destination, e.g. r2:hidayat-backups/db
#   BACKUP_SCHEMAS  optional  default "public auth storage"
#
# Run every night at 02:30 (crontab -e as root):
#   30 2 * * * . /etc/hidayat-backup.env && sh /opt/hidayat/scripts/backup-db.sh >> /var/log/hidayat-backup.log 2>&1
#
# Check a backup actually restores: sh scripts/restore-check.sh <file.dump>

set -eu
umask 077

: "${DATABASE_URL:?DATABASE_URL is not set}"
BACKUP_DIR=${BACKUP_DIR:-/var/backups/hidayat}
KEEP_DAYS=${KEEP_DAYS:-14}
BACKUP_SCHEMAS=${BACKUP_SCHEMAS:-public auth storage}

case "$KEEP_DAYS" in
  ''|*[!0-9]*) echo "KEEP_DAYS must be a whole number" >&2; exit 2 ;;
esac

log() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $*"; }

mkdir -p "$BACKUP_DIR"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
FILE="$BACKUP_DIR/hidayat-$STAMP.dump"
TMP="$FILE.partial"
trap 'rm -f "$TMP"' EXIT

SCHEMA_ARGS=""
for s in $BACKUP_SCHEMAS; do SCHEMA_ARGS="$SCHEMA_ARGS --schema=$s"; done

log "backup started"
# shellcheck disable=SC2086  # SCHEMA_ARGS is a list of flags on purpose
pg_dump --dbname="$DATABASE_URL" --format=custom --compress=6 \
  --no-owner $SCHEMA_ARGS --file="$TMP"

# A dump that cannot be listed is useless: fail loudly instead of keeping it.
pg_restore --list "$TMP" > /dev/null
mv "$TMP" "$FILE"
trap - EXIT

if command -v sha256sum > /dev/null 2>&1; then
  (cd "$BACKUP_DIR" && sha256sum "$(basename "$FILE")" > "$(basename "$FILE").sha256")
else
  (cd "$BACKUP_DIR" && shasum -a 256 "$(basename "$FILE")" > "$(basename "$FILE").sha256")
fi
SIZE=$(du -h "$FILE" | cut -f1)
log "backup written: $FILE ($SIZE)"

if [ -n "${BACKUP_REMOTE:-}" ]; then
  rclone copy "$FILE" "$BACKUP_REMOTE"
  rclone copy "$FILE.sha256" "$BACKUP_REMOTE"
  rclone delete --min-age "${KEEP_DAYS}d" "$BACKUP_REMOTE"
  log "uploaded to remote and pruned files older than $KEEP_DAYS days"
else
  log "BACKUP_REMOTE not set: backup kept on this server only"
fi

find "$BACKUP_DIR" -name 'hidayat-*.dump*' -type f -mtime +"$KEEP_DAYS" -delete
log "backup finished"

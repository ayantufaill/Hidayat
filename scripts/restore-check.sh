#!/bin/sh
# Prove a backup restores: load it into a throwaway Postgres in Docker and
# count the main tables. Touches nothing else.
#
# Usage: sh scripts/restore-check.sh /path/to/hidayat-YYYYMMDDTHHMMSSZ.dump
# Needs Docker. Run it monthly on a recent backup, and after any change to
# backup-db.sh.

set -eu
DUMP=${1:?usage: restore-check.sh <file.dump>}
[ -f "$DUMP" ] || { echo "No such file: $DUMP" >&2; exit 2; }

if [ -f "$DUMP.sha256" ]; then
  (cd "$(dirname "$DUMP")" && { sha256sum -c "$(basename "$DUMP").sha256" 2>/dev/null \
    || shasum -a 256 -c "$(basename "$DUMP").sha256"; }) > /dev/null
  echo "checksum OK"
fi

NAME=hidayat-restore-check-$$
cleanup() { docker rm -f "$NAME" > /dev/null 2>&1 || true; }
trap cleanup EXIT

docker run -d --name "$NAME" -e POSTGRES_PASSWORD=restorecheck postgres:15-alpine > /dev/null
until docker exec "$NAME" pg_isready -U postgres > /dev/null 2>&1; do sleep 1; done

# Supabase roles referenced by grants and policies.
docker exec "$NAME" psql -U postgres -q -c "
  DO \$\$ DECLARE r text; BEGIN
    FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','supabase_admin','supabase_auth_admin','supabase_storage_admin'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN', r); END IF;
    END LOOP; END \$\$;"

docker cp "$DUMP" "$NAME":/tmp/backup.dump
# Errors about Supabase extensions/roles missing in plain Postgres are
# expected; the table counts below are what matters.
docker exec "$NAME" pg_restore -U postgres -d postgres --no-owner /tmp/backup.dump > /dev/null 2>&1 || true

echo "rows restored:"
docker exec "$NAME" psql -U postgres -At -F ' ' -c "
  SELECT format('%-28s %s', c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND c.relname IN ('fatwas','profiles','students','short_courses','course_lectures',
                      'short_course_enrollments','payment_invoices','certificates','course_progress')
  ORDER BY 1;"

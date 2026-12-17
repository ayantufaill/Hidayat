#!/bin/sh
# Runs the LMS security tests against a throwaway Postgres in Docker.
# Usage: sh scripts/test-sql-security.sh   (needs Docker running)
set -e
cd "$(dirname "$0")/.."
NAME=hidayat-pgtest
if ! docker ps --format '{{.Names}}' | grep -qx "$NAME"; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test postgres:15-alpine >/dev/null
  until docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
fi
docker exec "$NAME" mkdir -p /sec
docker cp sql/tests/supabase_stub.sql "$NAME":/sec/00_supabase_stub.sql
docker cp sql/tests/test_lms_security.sql "$NAME":/sec/
docker cp sql/lms_security_2026-12-18.sql "$NAME":/sec/
docker cp combined_migration.sql "$NAME":/sec/
OUT=$(docker exec "$NAME" sh -c '
  psql -U postgres -qc "DROP DATABASE IF EXISTS lms_sec_test" -c "CREATE DATABASE lms_sec_test"
  psql -U postgres -d lms_sec_test -q -f /sec/00_supabase_stub.sql >/dev/null 2>&1
  psql -U postgres -d lms_sec_test -q -f /sec/combined_migration.sql >/dev/null 2>&1
  psql -U postgres -d lms_sec_test -f /sec/test_lms_security.sql 2>&1' | grep -oE '(PASS|FAIL) .*')
echo "$OUT"
PASS=$(echo "$OUT" | grep -c '^PASS' || true)
FAIL=$(echo "$OUT" | grep -c '^FAIL' || true)
echo "── $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ] && [ "$PASS" -gt 0 ]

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
docker cp sql/tests/test_lms_performance.sql "$NAME":/sec/
docker cp sql/lms_performance_2026-12-18.sql "$NAME":/sec/
docker cp sql/tests/test_lms_enrolment.sql "$NAME":/sec/
docker cp sql/lms_enrolment_2026-12-18.sql "$NAME":/sec/
docker cp sql/tests/test_lms_screens.sql "$NAME":/sec/
docker cp sql/lms_screens_2026-12-21.sql "$NAME":/sec/
docker cp sql/lms_security_2026-12-18.sql "$NAME":/sec/
docker cp combined_migration.sql "$NAME":/sec/
# Pass 1: security SQL only. Pass 2: security + performance SQL, then the
# performance checks. Every security test must pass both times.
OUT=$(docker exec "$NAME" sh -c '
  for pass in security perf; do
    psql -U postgres -qc "DROP DATABASE IF EXISTS lms_sec_test" -c "CREATE DATABASE lms_sec_test"
    psql -U postgres -d lms_sec_test -q -f /sec/00_supabase_stub.sql >/dev/null 2>&1
    psql -U postgres -d lms_sec_test -q -f /sec/combined_migration.sql >/dev/null 2>&1
    if [ "$pass" = perf ]; then
      { cat /sec/test_lms_security.sql; echo "\\i /sec/test_lms_performance.sql"; echo "\\i /sec/test_lms_enrolment.sql"; echo "\\i /sec/test_lms_screens.sql"; } > /sec/run.sql
      psql -U postgres -d lms_sec_test -v with_perf=1 -f /sec/run.sql 2>&1 | sed "s/\(PASS\|FAIL\) /\1 [+perf] /"
    else
      psql -U postgres -d lms_sec_test -f /sec/test_lms_security.sql 2>&1
    fi
  done' | grep -oE '(PASS|FAIL) .*')
echo "$OUT"
PASS=$(echo "$OUT" | grep -c '^PASS' || true)
FAIL=$(echo "$OUT" | grep -c '^FAIL' || true)
echo "── $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ] && [ "$PASS" -gt 0 ]

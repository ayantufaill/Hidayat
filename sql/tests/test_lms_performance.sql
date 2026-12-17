-- Checks for sql/lms_performance_2026-12-18.sql.
-- Runs after test_lms_security.sql (with_perf pass) in the same database.
\set ON_ERROR_STOP 0
\set QUIET 1

CREATE OR REPLACE FUNCTION pg_temp.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS
$$ BEGIN RAISE NOTICE '% %', CASE WHEN cond THEN 'PASS' ELSE 'FAIL' END, label; END $$;
RESET ROLE;
SET SESSION AUTHORIZATION postgres;

CREATE TEMP VIEW pol AS
SELECT policyname, tablename, coalesce(qual, '') || ' ' || coalesce(with_check, '') AS expr
FROM pg_policies WHERE schemaname = 'public';

-- profiles is skipped on purpose: its update policy reads profiles itself.
SELECT pg_temp.ok('perf 1: no policy calls auth.uid() per row (except profiles)',
  NOT EXISTS (SELECT 1 FROM pol WHERE tablename <> 'profiles' AND expr ~ '(?<!SELECT )(?<![\w.])auth\.(uid|role|jwt)\(\)'));
SELECT pg_temp.ok('perf 2: no policy calls role helpers per row (except profiles)',
  NOT EXISTS (SELECT 1 FROM pol WHERE tablename <> 'profiles' AND expr ~ '(?<!SELECT )(?<![\w.])(public\.)?(get_my_role|get_my_student_id|is_staff|is_admin)\(\)'));
SELECT pg_temp.ok('perf 3: policies were actually rewritten',
  (SELECT count(*) FROM pol WHERE expr ~ 'SELECT (public\.)?get_my_role\(\)') > 20);
SELECT pg_temp.ok('perf 4: lecture and resource reads no longer call has_course_access per row',
  NOT EXISTS (SELECT 1 FROM pol WHERE tablename IN ('course_lectures', 'lecture_resources', 'course_resources')
              AND expr ~ 'has_course_access'));

SELECT pg_temp.ok('perf 4b: profiles policies left as they were',
  NOT EXISTS (SELECT 1 FROM pol WHERE tablename = 'profiles' AND expr ~ 'SELECT (auth\.uid|(public\.)?get_my_role)\(\)'));
SELECT pg_temp.ok('perf 4c: no API query hits policy recursion', pg_temp.rls_recursion_errors() = 0);

-- Running the file again changes nothing.
CREATE TEMP TABLE before_rerun AS SELECT policyname, tablename, expr FROM pol;
\i /sec/lms_performance_2026-12-18.sql
\set QUIET 1
SELECT pg_temp.ok('perf 5: second run is a no-op',
  NOT EXISTS ((SELECT policyname, tablename, expr FROM pol EXCEPT SELECT * FROM before_rerun)
              UNION ALL (SELECT * FROM before_rerun EXCEPT SELECT policyname, tablename, expr FROM pol)));

SELECT pg_temp.ok('perf 6: indexes exist',
  (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN
    ('idx_payment_invoices_status_submitted', 'idx_enrollments_status_enrolled', 'idx_course_lectures_course_position')) = 3);

-- The planner now evaluates the helper once (InitPlan) instead of per row.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false),
       set_config('request.jwt.claim.role', 'authenticated', false);
SET ROLE authenticated;
DO $$
DECLARE plan text := '';
        line text;
BEGIN
  FOR line IN EXECUTE 'EXPLAIN SELECT * FROM public.course_progress' LOOP
    plan := plan || line || E'\n';
  END LOOP;
  PERFORM pg_temp.ok('perf 7: course_progress policy uses an InitPlan', plan ~ 'InitPlan');
END $$;
SELECT pg_temp.ok('perf 8: student still sees own enrolment only',
  (SELECT count(*) FROM public.short_course_enrollments) = 1);
SELECT pg_temp.ok('perf 9: enrolled student sees free and paid lectures',
  (SELECT count(*) FROM public.course_lectures) = 2);
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', 'anon', false);
SET ROLE anon;
SELECT pg_temp.ok('perf 10: visitor never sees a paid lecture row',
  (SELECT count(*) FROM public.course_lectures WHERE NOT is_free_preview) = 0);
SELECT pg_temp.ok('perf 11: visitor sees no lecture resources',
  (SELECT count(*) FROM public.lecture_resources) = 0);
RESET ROLE;

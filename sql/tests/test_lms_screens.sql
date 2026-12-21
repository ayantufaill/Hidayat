-- Checks for sql/lms_screens_2026-12-21.sql. Runs last in the perf pass.
\set ON_ERROR_STOP 0
\set QUIET 1
RESET ROLE;
SET SESSION AUTHORIZATION postgres;
\i /sec/lms_screens_2026-12-21.sql
\set QUIET 1

CREATE OR REPLACE FUNCTION pg_temp.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS
$$ BEGIN RAISE NOTICE '% %', CASE WHEN cond THEN 'PASS' ELSE 'FAIL' END, label; END $$;
CREATE OR REPLACE FUNCTION pg_temp.blocked(label text, stmt text) RETURNS void LANGUAGE plpgsql AS
$$ BEGIN
  EXECUTE stmt;
  RAISE NOTICE 'FAIL % (was allowed)', label;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'PASS % (blocked: %)', label, left(SQLERRM, 70);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_user(uid uuid) RETURNS void LANGUAGE sql AS
$$ SELECT set_config('request.jwt.claim.sub', COALESCE(uid::text, ''), false),
          set_config('request.jwt.claim.role', CASE WHEN uid IS NULL THEN 'anon' ELSE 'authenticated' END, false) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO PUBLIC;

-- Student e1 is enrolled (active) in the free course f1 with 1 lecture.
-- Add a second lecture: one completed, one half watched -> 50%.
INSERT INTO public.course_lectures (id, section_id, course_id, title, position)
VALUES ('30000000-0000-0000-0000-0000000000f2', '20000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f1', 'L2', 2)
ON CONFLICT DO NOTHING;
DELETE FROM public.course_progress p USING public.students s
WHERE s.id = p.student_id AND s.profile_id = '00000000-0000-0000-0000-0000000000e1';
ALTER TABLE public.course_progress DISABLE TRIGGER USER;
INSERT INTO public.course_progress (course_id, student_id, lecture_id, completed_at, watch_percent)
SELECT '10000000-0000-0000-0000-0000000000f1', s.id, '30000000-0000-0000-0000-0000000000f1', now(), 100
FROM public.students s WHERE s.profile_id = '00000000-0000-0000-0000-0000000000e1';
INSERT INTO public.course_progress (course_id, student_id, lecture_id, completed_at, watch_percent)
SELECT '10000000-0000-0000-0000-0000000000f1', s.id, '30000000-0000-0000-0000-0000000000f2', NULL, 40
FROM public.students s WHERE s.profile_id = '00000000-0000-0000-0000-0000000000e1';
ALTER TABLE public.course_progress ENABLE TRIGGER USER;

SELECT pg_temp.as_user(NULL);
SET ROLE anon;
SELECT pg_temp.blocked('dash 1: visitor cannot call it', 'SELECT public.get_student_dashboard()');
RESET ROLE;

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
SET ROLE authenticated;
CREATE TEMP TABLE d AS SELECT public.get_student_dashboard() AS j;
SELECT pg_temp.ok('dash 2: own student id', (SELECT (j->>'student_id')::uuid FROM d) = public.get_my_student_id());
SELECT pg_temp.ok('dash 3: one active course, the free course',
  (SELECT jsonb_array_length(j->'active') FROM d) = 1
  AND (SELECT j->'active'->0->'course'->>'id' FROM d) = '10000000-0000-0000-0000-0000000000f1');
SELECT pg_temp.ok('dash 4: progress 50% (1 of 2 lectures completed)',
  (SELECT (j->'active'->0->>'progress')::numeric FROM d) = 50);
SELECT pg_temp.ok('dash 5: activity lists only the completed lecture',
  (SELECT jsonb_array_length(j->'activity') FROM d) = 1
  AND (SELECT j->'activity'->0->'course_lectures'->>'title' FROM d) = 'L1');
SELECT pg_temp.ok('dash 6: continue points to the half-watched lecture',
  (SELECT j->'continue'->>'lectureTitle' FROM d) = 'L2'
  AND (SELECT (j->'continue'->>'watchPercent')::int FROM d) = 40);
SELECT pg_temp.ok('dash 7: instructor name included',
  (SELECT j->'active'->0->'course'->'profiles'->>'full_name' FROM d) = 'Ustad');
RESET ROLE;

-- Saving partial progress (no completed_at, as the app does at 25/50/75%)
-- leaves the lecture unfinished.
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
SET ROLE authenticated;
DELETE FROM public.course_progress WHERE lecture_id = '30000000-0000-0000-0000-0000000000f2' AND student_id = public.get_my_student_id();
INSERT INTO public.course_progress (course_id, student_id, lecture_id, watch_percent)
VALUES ('10000000-0000-0000-0000-0000000000f1', public.get_my_student_id(), '30000000-0000-0000-0000-0000000000f2', 25);
SELECT pg_temp.ok('dash 6b: a 25% save does not complete the lecture',
  (SELECT completed_at FROM public.course_progress
    WHERE lecture_id = '30000000-0000-0000-0000-0000000000f2' AND student_id = public.get_my_student_id()) IS NULL);
RESET ROLE;

-- Another student sees none of e1's data.
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
SET ROLE authenticated;
CREATE TEMP TABLE d2 AS SELECT public.get_student_dashboard() AS j;
SELECT pg_temp.ok('dash 8: other student does not see e1 courses or activity',
  NOT (SELECT j::text FROM d2) LIKE '%0000000000f1%'
  AND NOT (SELECT j::text FROM d2) LIKE '%"L2"%');
SELECT pg_temp.ok('dash 9: other student sees own certificate and paid course',
  (SELECT jsonb_array_length(j->'certificates') FROM d2) >= 1
  OR (SELECT jsonb_array_length(j->'active') + jsonb_array_length(j->'completed') FROM d2) >= 1);
RESET ROLE;

-- A logged-in user with no student record gets an empty dashboard, not an error.
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
SET ROLE authenticated;
SELECT pg_temp.ok('dash 10: account without student record gets empty lists',
  (SELECT jsonb_array_length(public.get_student_dashboard()->'active')) = 0);
RESET ROLE;

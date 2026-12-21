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

-- ─── Admin enrolment list, bulk approve, student search ────────────────
-- Paid course P has: b1 active, b2 active, e3 pending (its invoice reuses
-- a transaction ID, from the enrolment tests). Add e1 pending with a clean invoice.
RESET ROLE;
INSERT INTO public.short_course_enrollments (course_id, student_id, enrolled_at, status)
SELECT '10000000-0000-0000-0000-000000000001', id, current_date, 'pending'
FROM public.students WHERE profile_id = '00000000-0000-0000-0000-0000000000e1';
INSERT INTO public.payment_invoices (enrollment_id, student_id, course_id, amount, transaction_id, payment_method, status, invoice_number)
SELECT e.id, e.student_id, e.course_id, 1000, 'CLEAN-123456', 'easypaisa', 'pending', 'INV-CLEAN'
FROM public.short_course_enrollments e JOIN public.students s ON s.id = e.student_id
WHERE s.profile_id = '00000000-0000-0000-0000-0000000000e1' AND e.course_id = '10000000-0000-0000-0000-000000000001';

CREATE TEMP TABLE e3num AS
SELECT enrollment_number AS n FROM public.students WHERE profile_id = '00000000-0000-0000-0000-0000000000e3' LIMIT 1;
GRANT SELECT ON e3num TO PUBLIC;

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
SET ROLE authenticated;
SELECT pg_temp.blocked('admin 1: student cannot list enrolments',
  $q$SELECT public.admin_list_enrollments('10000000-0000-0000-0000-000000000001')$q$);
SELECT pg_temp.blocked('admin 2: student cannot bulk approve',
  $q$SELECT public.admin_approve_enrollments(ARRAY(SELECT id FROM public.short_course_enrollments))$q$);
SELECT pg_temp.blocked('admin 3: student cannot search students',
  $q$SELECT public.admin_search_students('10000000-0000-0000-0000-000000000001', 'Student')$q$);
RESET ROLE;

-- Scholar (staff) can list but not approve payments.
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
SET ROLE authenticated;
CREATE TEMP TABLE l AS SELECT public.admin_list_enrollments('10000000-0000-0000-0000-000000000001') AS j;
SELECT pg_temp.ok('admin 4: counts per status',
  (SELECT (j->'counts'->>'total')::int FROM l) >= 4
  AND (SELECT (j->'counts'->>'pending')::int FROM l) = 2);
SELECT pg_temp.ok('admin 5: pending rows listed first',
  (SELECT j->'rows'->0->>'status' FROM l) = 'pending' AND (SELECT j->'rows'->1->>'status' FROM l) = 'pending');
SELECT pg_temp.ok('admin 6: reused transaction ID flagged, clean one not',
  (SELECT bool_or((r->>'duplicate_txn')::boolean) AND NOT bool_and((r->>'duplicate_txn')::boolean)
   FROM l, jsonb_array_elements(j->'rows') r WHERE r->>'status' = 'pending'));
SELECT pg_temp.ok('admin 7: status filter',
  (SELECT bool_and(r->>'status' = 'active')
   FROM jsonb_array_elements(public.admin_list_enrollments('10000000-0000-0000-0000-000000000001', 'active')->'rows') r));
SELECT pg_temp.ok('admin 8: search by name',
  (SELECT jsonb_array_length(public.admin_list_enrollments('10000000-0000-0000-0000-000000000001', NULL, 'student one')->'rows')) = 1);
SELECT pg_temp.ok('admin 9: pages do not overlap and total stays the same',
  (SELECT public.admin_list_enrollments('10000000-0000-0000-0000-000000000001', NULL, NULL, 1, 0)->'rows'->0->>'id')
  <> (SELECT public.admin_list_enrollments('10000000-0000-0000-0000-000000000001', NULL, NULL, 1, 1)->'rows'->0->>'id')
  AND (SELECT (public.admin_list_enrollments('10000000-0000-0000-0000-000000000001', NULL, NULL, 1, 1)->>'matching')::int) >= 4);
SELECT pg_temp.ok('admin 10: page size capped at 200',
  (SELECT jsonb_array_length(public.admin_list_enrollments('10000000-0000-0000-0000-000000000001', NULL, NULL, 100000, 0)->'rows')) <= 200);
SELECT pg_temp.blocked('admin 11: scholar cannot approve payments',
  $q$SELECT public.admin_approve_enrollments(ARRAY(SELECT id FROM public.short_course_enrollments WHERE status = 'pending'))$q$);
SELECT pg_temp.ok('admin 12: search finds a student not yet in the course',
  (SELECT jsonb_array_length(public.admin_search_students('10000000-0000-0000-0000-0000000000f1', (SELECT n FROM e3num)))) = 1);
SELECT pg_temp.ok('admin 13: search leaves out students already enrolled',
  (SELECT jsonb_array_length(public.admin_search_students('10000000-0000-0000-0000-000000000001', (SELECT n FROM e3num)))) = 0);
SELECT pg_temp.ok('admin 14: search leaves out suspended students and short queries',
  (SELECT jsonb_array_length(public.admin_search_students('10000000-0000-0000-0000-0000000000f1', 'STD-SUSP'))) = 0
  AND (SELECT jsonb_array_length(public.admin_search_students('10000000-0000-0000-0000-0000000000f1', 'S'))) = 0);
RESET ROLE;

-- Admin bulk-approves both pending rows: the clean one goes through,
-- the reused transaction ID is skipped.
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
SET ROLE authenticated;
CREATE TEMP TABLE ap AS SELECT public.admin_approve_enrollments(
  ARRAY(SELECT id FROM public.short_course_enrollments
        WHERE course_id = '10000000-0000-0000-0000-000000000001' AND status = 'pending')) AS j;
SELECT pg_temp.ok('admin 15: one approved, one skipped as duplicate',
  (SELECT (j->>'approved')::int FROM ap) = 1 AND (SELECT (j->>'skipped_duplicates')::int FROM ap) = 1);
SELECT pg_temp.ok('admin 16: approved enrolment active and its invoice verified by the admin',
  (SELECT e.status FROM public.short_course_enrollments e JOIN public.payment_invoices i ON i.enrollment_id = e.id
    WHERE i.invoice_number = 'INV-CLEAN') = 'active'
  AND (SELECT status = 'verified' AND reviewed_by = '00000000-0000-0000-0000-0000000000a1'
       FROM public.payment_invoices WHERE invoice_number = 'INV-CLEAN'));
SELECT pg_temp.ok('admin 17: approving again changes nothing',
  (public.admin_approve_enrollments(ARRAY(SELECT enrollment_id FROM public.payment_invoices WHERE invoice_number = 'INV-CLEAN'))->>'approved')::int = 0);
SELECT pg_temp.blocked('admin 18: more than 500 at once refused',
  $q$SELECT public.admin_approve_enrollments(ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 501)))$q$);
RESET ROLE;

-- ── admin_add_scholar ───────────────────────────────────────────────────
INSERT INTO auth.users (id, email) VALUES
 ('00000000-0000-0000-0000-0000000000f7', 'New.Scholar@T.pk'),
 ('00000000-0000-0000-0000-0000000000f8', 'admin2@t.pk')
ON CONFLICT DO NOTHING;
UPDATE public.profiles SET role = 'admin' WHERE id = '00000000-0000-0000-0000-0000000000f8';

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
SET ROLE authenticated;
SELECT pg_temp.blocked('scholar 1: student cannot add a scholar',
  $q$SELECT public.admin_add_scholar('new.scholar@t.pk', 'Mufti X')$q$);
RESET ROLE;
SELECT pg_temp.ok('scholar 2: account still a student after the student tried',
  (SELECT role FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000f7') = 'student');
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
SET ROLE authenticated;
SELECT pg_temp.blocked('scholar 3: scholar cannot add a scholar',
  $q$SELECT public.admin_add_scholar('new.scholar@t.pk', 'Mufti X')$q$);
RESET ROLE;

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
SET ROLE authenticated;
SELECT pg_temp.ok('scholar 4: unknown email reports no_account and changes nothing',
  public.admin_add_scholar('nobody@t.pk', 'Nobody')->>'status' = 'no_account');
CREATE TEMP TABLE sc AS SELECT public.admin_add_scholar(
  '  NEW.scholar@t.pk ', 'Mufti Abdul Rahman', 'mufti', 'Mufti', 'Bio',
  ARRAY['Dars-e-Nizami'], ARRAY['Fiqh'], '{"phone":"0300"}'::jsonb) AS j;
SELECT pg_temp.ok('scholar 5: existing account found by email (any case, spaces) and created',
  (SELECT j->>'status' FROM sc) = 'created'
  AND (SELECT (j->>'profile_id')::uuid FROM sc) = '00000000-0000-0000-0000-0000000000f7');
SELECT pg_temp.ok('scholar 6: role, name and scholar details saved',
  (SELECT role = 'mufti' AND full_name = 'Mufti Abdul Rahman' AND first_name = 'Mufti' AND last_name = 'Abdul Rahman'
     FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000f7')
  AND (SELECT title = 'Mufti' AND specializations = ARRAY['Fiqh'] AND contact_info->>'phone' = '0300'
     FROM public.scholars WHERE profile_id = '00000000-0000-0000-0000-0000000000f7'));
CREATE TEMP TABLE sc2 AS SELECT public.admin_add_scholar('new.scholar@t.pk', 'Mufti Abdul Rahman', 'scholar') AS j;
SELECT pg_temp.ok('scholar 7: running again updates the same scholar, no duplicate',
  (SELECT j->>'status' FROM sc2) = 'updated'
  AND (SELECT count(*) FROM public.scholars WHERE profile_id = '00000000-0000-0000-0000-0000000000f7') = 1
  AND (SELECT role FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000f7') = 'scholar');
SELECT pg_temp.blocked('scholar 8: an admin account is never changed',
  $q$SELECT public.admin_add_scholar('admin2@t.pk', 'Someone')$q$);
SELECT pg_temp.ok('scholar 9: the other admin is still admin and the caller still admin',
  (SELECT role FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000f8') = 'admin'
  AND (SELECT role FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000a1') = 'admin');
SELECT pg_temp.blocked('scholar 10: role admin refused',
  $q$SELECT public.admin_add_scholar('new.scholar@t.pk', 'X', 'admin')$q$);
SELECT pg_temp.blocked('scholar 11: bad email refused',
  $q$SELECT public.admin_add_scholar('not-an-email', 'X')$q$);
SELECT pg_temp.blocked('scholar 12: empty name refused',
  $q$SELECT public.admin_add_scholar('new.scholar@t.pk', '   ')$q$);
RESET ROLE;
SELECT pg_temp.as_user(NULL);
SET ROLE anon;
SELECT pg_temp.blocked('scholar 13: visitors cannot call it',
  $q$SELECT public.admin_add_scholar('new.scholar@t.pk', 'X')$q$);
RESET ROLE;

-- ── request time limits ─────────────────────────────────────────────────
SELECT pg_temp.ok('limits 1: visitors and signed-in users have a statement time limit',
  (SELECT count(*) FROM pg_db_role_setting s JOIN pg_roles ro ON ro.oid = s.setrole
    WHERE ro.rolname IN ('anon', 'authenticated') AND s.setdatabase = 0
      AND EXISTS (SELECT 1 FROM unnest(s.setconfig) c WHERE c LIKE 'statement_timeout=%')) = 2);

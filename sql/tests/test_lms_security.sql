-- Attack/regression tests for sql/lms_security_2026-12-18.sql
-- Run with: sh scripts/test-sql-security.sh
-- Output lines start with PASS or FAIL.
\set ON_ERROR_STOP 0
\set QUIET 1

-- ── helpers (as postgres) ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION pg_temp.as_user(uid uuid) RETURNS void LANGUAGE sql AS
$$ SELECT set_config('request.jwt.claim.sub', COALESCE(uid::text, ''), false),
          set_config('request.jwt.claim.role', CASE WHEN uid IS NULL THEN 'anon' ELSE 'authenticated' END, false) $$;

-- ── seed ────────────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    CREATE ROLE supabase_auth_admin NOLOGIN;
  END IF;
END $$;
GRANT ALL ON public.profiles TO supabase_auth_admin;
GRANT USAGE ON SCHEMA public TO supabase_auth_admin;

INSERT INTO auth.users (id, email) VALUES
 ('00000000-0000-0000-0000-0000000000a1', 'admin@t'),
 ('00000000-0000-0000-0000-0000000000b1', 's1@t'),
 ('00000000-0000-0000-0000-0000000000b2', 's2@t'),
 ('00000000-0000-0000-0000-0000000000c1', 'teacher@t')
ON CONFLICT DO NOTHING;
UPDATE public.profiles SET role = 'admin',   full_name = 'Admin'   WHERE id = '00000000-0000-0000-0000-0000000000a1';
UPDATE public.profiles SET role = 'scholar', full_name = 'Ustad'   WHERE id = '00000000-0000-0000-0000-0000000000c1';
UPDATE public.profiles SET full_name = 'Student One' WHERE id = '00000000-0000-0000-0000-0000000000b1';

INSERT INTO public.short_courses (id, title, fee, status, created_by)
VALUES ('10000000-0000-0000-0000-000000000001', 'Paid Course', 1000, 'published', '00000000-0000-0000-0000-0000000000c1');
INSERT INTO public.course_sections (id, course_id, title) VALUES
 ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'S1');
INSERT INTO public.course_lectures (id, section_id, course_id, title, position, video_url, content_text, is_free_preview) VALUES
 ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Intro', 1, 'https://youtu.be/free', 'free text', true),
 ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Paid', 2, 'https://youtu.be/paid', 'paid text', false);
INSERT INTO public.lecture_resources (lecture_id, title, resource_type, url) VALUES
 ('30000000-0000-0000-0000-000000000002', 'Notes', 'link', 'https://x/notes.pdf');
INSERT INTO public.quizzes (id, course_id, title, passing_score, attempts_allowed, is_published) VALUES
 ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Quiz', 70, 3, true);
INSERT INTO public.quiz_questions (id, quiz_id, question_type, question_text, points) VALUES
 ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'multiple_choice', '2+2?', 1);
INSERT INTO public.quiz_options (id, question_id, option_text, is_correct, position) VALUES
 ('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', '4', true, 0),
 ('60000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001', '5', false, 1);
-- S1 is a paying, approved student.
INSERT INTO public.short_course_enrollments (course_id, student_id, enrolled_at, status)
SELECT '10000000-0000-0000-0000-000000000001', id, current_date, 'active'
FROM public.students WHERE profile_id = '00000000-0000-0000-0000-0000000000b1';

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
-- the security file narrows quiz_options again; re-apply it after the broad grant
\i /sec/lms_security_2026-12-18.sql
-- Second pass of the runner: also apply the performance rewrite, so every
-- security test also proves the rewritten policies grant the same access.
\if :{?with_perf}
\i /sec/lms_performance_2026-12-18.sql
\endif
\set QUIET 1

-- generic checker: run sql, compare a boolean
CREATE OR REPLACE FUNCTION pg_temp.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS
$$ BEGIN RAISE NOTICE '% %', CASE WHEN cond THEN 'PASS' ELSE 'FAIL' END, label; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO PUBLIC;

-- expects the statement to raise
CREATE OR REPLACE FUNCTION pg_temp.blocked(label text, stmt text) RETURNS void LANGUAGE plpgsql AS
$$ BEGIN
  EXECUTE stmt;
  RAISE NOTICE 'FAIL % (was allowed)', label;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'PASS % (blocked: %)', label, left(SQLERRM, 70);
END $$;

-- ════════════════════ Student 2 (not enrolled) ═══════════════════════
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
SET ROLE authenticated;

SELECT pg_temp.blocked('1a enrol self as ACTIVE (skip payment)',
  $q$INSERT INTO public.short_course_enrollments (course_id, student_id, enrolled_at, status)
     VALUES ('10000000-0000-0000-0000-000000000001', public.get_my_student_id(), current_date, 'active')$q$);
SELECT pg_temp.blocked('1b enrol self pending but progress 100',
  $q$INSERT INTO public.short_course_enrollments (course_id, student_id, enrolled_at, status, progress_pct)
     VALUES ('10000000-0000-0000-0000-000000000001', public.get_my_student_id(), current_date, 'pending', 100)$q$);
INSERT INTO public.short_course_enrollments (course_id, student_id, enrolled_at, status)
VALUES ('10000000-0000-0000-0000-000000000001', public.get_my_student_id(), current_date, 'pending');
SELECT pg_temp.ok('1c enrol self as PENDING still works',
  EXISTS (SELECT 1 FROM public.short_course_enrollments WHERE student_id = public.get_my_student_id() AND status = 'pending'));
UPDATE public.short_course_enrollments SET status = 'active' WHERE student_id = public.get_my_student_id();
SELECT pg_temp.ok('1d self-approve via UPDATE has no effect',
  (SELECT status FROM public.short_course_enrollments WHERE student_id = public.get_my_student_id()) = 'pending');

SELECT pg_temp.blocked('1e forge VERIFIED invoice',
  $q$INSERT INTO public.payment_invoices (enrollment_id, student_id, course_id, amount, transaction_id, payment_method, status, invoice_number)
     SELECT id, student_id, course_id, 1000, 'TX1', 'easypaisa', 'verified', 'INV-A' FROM public.short_course_enrollments WHERE student_id = public.get_my_student_id()$q$);
SELECT pg_temp.blocked('1f invoice with wrong amount (Rs 1)',
  $q$INSERT INTO public.payment_invoices (enrollment_id, student_id, course_id, amount, transaction_id, payment_method, status, invoice_number)
     SELECT id, student_id, course_id, 1, 'TX1', 'easypaisa', 'pending', 'INV-B' FROM public.short_course_enrollments WHERE student_id = public.get_my_student_id()$q$);
INSERT INTO public.payment_invoices (enrollment_id, student_id, course_id, amount, transaction_id, payment_method, status, invoice_number)
SELECT id, student_id, course_id, 1000, 'TX1', 'easypaisa', 'pending', 'INV-C' FROM public.short_course_enrollments WHERE student_id = public.get_my_student_id();
SELECT pg_temp.ok('1g honest pending invoice still works',
  EXISTS (SELECT 1 FROM public.payment_invoices WHERE invoice_number = 'INV-C'));

SELECT pg_temp.ok('2a not enrolled: table shows only free-preview lecture',
  (SELECT count(*) FROM public.course_lectures WHERE course_id = '10000000-0000-0000-0000-000000000001') = 1);
SELECT pg_temp.ok('2b not enrolled: outline lists both lectures',
  (SELECT count(*) FROM public.get_course_lectures('10000000-0000-0000-0000-000000000001')) = 2);
SELECT pg_temp.ok('2c not enrolled: paid video hidden, free video shown',
  (SELECT video_url FROM public.get_course_lectures('10000000-0000-0000-0000-000000000001') WHERE title = 'Paid') IS NULL
  AND (SELECT video_url FROM public.get_course_lectures('10000000-0000-0000-0000-000000000001') WHERE title = 'Intro') IS NOT NULL);
SELECT pg_temp.ok('2d not enrolled: lecture resources hidden', (SELECT count(*) FROM public.lecture_resources) = 0);
SELECT pg_temp.blocked('2e mark lecture complete without enrolment',
  $q$INSERT INTO public.course_progress (course_id, student_id, lecture_id)
     VALUES ('10000000-0000-0000-0000-000000000001', public.get_my_student_id(), '30000000-0000-0000-0000-000000000002')$q$);

SELECT pg_temp.blocked('3a read quiz answer key (is_correct)', $q$SELECT is_correct FROM public.quiz_options$q$);
SELECT pg_temp.blocked('3b read answer key via select *', $q$SELECT * FROM public.quiz_options$q$);
SELECT pg_temp.ok('3c quiz options without answers still readable',
  (SELECT count(*) FROM (SELECT id, question_id, option_text, position FROM public.quiz_options) x) = 2);
SELECT pg_temp.blocked('3d answer key RPC as student', $q$SELECT * FROM public.get_quiz_answer_key('40000000-0000-0000-0000-000000000001')$q$);
SELECT pg_temp.blocked('3e submit quiz without enrolment',
  $q$SELECT * FROM public.submit_quiz_attempt('40000000-0000-0000-0000-000000000001', '{}'::jsonb)$q$);
SELECT pg_temp.blocked('4a self-issue certificate (insert)',
  $q$INSERT INTO public.certificates (student_id, course_id, certificate_number, verification_code, student_name, course_title)
     VALUES (public.get_my_student_id(), '10000000-0000-0000-0000-000000000001', 'X1', 'X1', 'Me', 'Paid Course')$q$);
SELECT pg_temp.blocked('4b issue_my_certificate without completing', $q$SELECT public.issue_my_certificate('10000000-0000-0000-0000-000000000001')$q$);
SELECT pg_temp.blocked('4c call internal certificate function', $q$SELECT public.issue_certificate_internal(public.get_my_student_id(), '10000000-0000-0000-0000-000000000001')$q$);
SELECT pg_temp.blocked('4d call internal progress function', $q$SELECT public.refresh_enrollment_progress(public.get_my_student_id(), '10000000-0000-0000-0000-000000000001')$q$);

SELECT pg_temp.blocked('5a promote self to admin',
  $q$UPDATE public.profiles SET role = 'admin' WHERE id = auth.uid()$q$);
UPDATE public.profiles SET role = 'admin' WHERE id = auth.uid();
SELECT pg_temp.ok('5b role still student after attempt', public.get_my_role() = 'student');
UPDATE public.profiles SET full_name = 'Student Two' WHERE id = auth.uid();
RESET ROLE;
SELECT pg_temp.ok('5c own name edit still works',
  (SELECT full_name FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000b2') = 'Student Two');

-- signup with {"role":"admin"} metadata, exactly as the auth service does it,
-- against the WORST-CASE (old) handle_new_user that trusts metadata.
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
BEGIN
  INSERT INTO public.profiles (id, role, full_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'role', 'student'), NEW.email);
  RETURN NEW;
END $f$;
GRANT USAGE ON SCHEMA auth TO supabase_auth_admin;
GRANT INSERT, SELECT ON auth.users TO supabase_auth_admin;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', '', false);
SET SESSION AUTHORIZATION supabase_auth_admin;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('00000000-0000-0000-0000-0000000000d1', 'hacker@t', '{"role":"admin"}');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.ok('5d signup cannot pick admin role',
  (SELECT role FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000d1') = 'student');

-- ════════════════════ Student 1 (enrolled, active) ════════════════════
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
SET ROLE authenticated;
SELECT pg_temp.ok('2f enrolled: sees both lectures', (SELECT count(*) FROM public.course_lectures) = 2);
SELECT pg_temp.ok('2g enrolled: outline gives paid video',
  (SELECT video_url FROM public.get_course_lectures('10000000-0000-0000-0000-000000000001') WHERE title = 'Paid') IS NOT NULL);
SELECT pg_temp.ok('2h enrolled: sees lecture resources', (SELECT count(*) FROM public.lecture_resources) = 1);

SELECT pg_temp.blocked('3f write own quiz attempt directly',
  $q$INSERT INTO public.quiz_attempts (quiz_id, student_id, score, percentage, passed)
     VALUES ('40000000-0000-0000-0000-000000000001', public.get_my_student_id(), 1, 100, true)$q$);
SELECT pg_temp.ok('3g wrong answer graded as fail',
  NOT (SELECT passed FROM public.submit_quiz_attempt('40000000-0000-0000-0000-000000000001',
        '{"50000000-0000-0000-0000-000000000001":"60000000-0000-0000-0000-000000000002"}')));
UPDATE public.quiz_attempts SET passed = true, percentage = 100;
SELECT pg_temp.ok('3h editing own score has no effect',
  NOT EXISTS (SELECT 1 FROM public.quiz_attempts WHERE passed));
SELECT pg_temp.ok('3i garbage option id is graded wrong',
  NOT (SELECT passed FROM public.submit_quiz_attempt('40000000-0000-0000-0000-000000000001',
        '{"50000000-0000-0000-0000-000000000001":"not-a-uuid"}')));
SELECT pg_temp.ok('3j right answer passes with 100%',
  (SELECT passed AND percentage = 100 FROM public.submit_quiz_attempt('40000000-0000-0000-0000-000000000001',
        '{"50000000-0000-0000-0000-000000000001":"60000000-0000-0000-0000-000000000001"}')));
SELECT pg_temp.blocked('3k fourth attempt over limit of 3',
  $q$SELECT * FROM public.submit_quiz_attempt('40000000-0000-0000-0000-000000000001', '{}'::jsonb)$q$);

INSERT INTO public.course_progress (course_id, student_id, lecture_id)
VALUES ('10000000-0000-0000-0000-000000000001', public.get_my_student_id(), '30000000-0000-0000-0000-000000000001');
SELECT pg_temp.ok('6a progress computed on server (2 of 3 items = 66.7%)',
  (SELECT progress_pct FROM public.short_course_enrollments WHERE student_id = public.get_my_student_id()) = 66.7);
SELECT pg_temp.ok('6b no certificate before completion', (SELECT count(*) FROM public.certificates) = 0);
INSERT INTO public.course_progress (course_id, student_id, lecture_id)
VALUES ('10000000-0000-0000-0000-000000000001', public.get_my_student_id(), '30000000-0000-0000-0000-000000000002');
SELECT pg_temp.ok('6c completing course marks enrolment completed',
  (SELECT status FROM public.short_course_enrollments WHERE student_id = public.get_my_student_id()) = 'completed');
SELECT pg_temp.ok('6d certificate issued automatically with real name',
  (SELECT student_name FROM public.certificates WHERE student_id = public.get_my_student_id()) = 'Student One');
SELECT pg_temp.ok('6e issue_my_certificate returns the same certificate',
  (SELECT (public.issue_my_certificate('10000000-0000-0000-0000-000000000001')).id)
  = (SELECT id FROM public.certificates WHERE student_id = public.get_my_student_id()));
SELECT pg_temp.ok('6f still exactly one certificate', (SELECT count(*) FROM public.certificates) = 1);
CREATE TEMP TABLE IF NOT EXISTS code AS SELECT verification_code FROM public.certificates;
GRANT SELECT ON code TO anon;
RESET ROLE;

-- ════════════════════ Other student / public ══════════════════════════
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
SET ROLE authenticated;
SELECT pg_temp.ok('4e other students cannot list your certificate', (SELECT count(*) FROM public.certificates) = 0);
RESET ROLE;
SELECT pg_temp.as_user(NULL);
SET ROLE anon;
SELECT pg_temp.ok('4f public verification works',
  (SELECT valid FROM public.verify_certificate_secure((SELECT lower(verification_code) FROM code))));
SELECT pg_temp.ok('4g bogus code is not valid',
  NOT EXISTS (SELECT 1 FROM public.verify_certificate_secure('HDYNOPE')));
SELECT pg_temp.ok('2i anon: outline works, paid video hidden',
  (SELECT count(*) FROM public.get_course_lectures('10000000-0000-0000-0000-000000000001') WHERE video_url IS NULL) = 1);
SELECT pg_temp.ok('2j anon: at most the free lecture via table', (SELECT count(*) FROM public.course_lectures) <= 1);
RESET ROLE;

-- ════════════════════ Staff flows still work ══════════════════════════
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
SET ROLE authenticated;
SELECT pg_temp.ok('7a teacher reads answer key via RPC',
  (SELECT count(*) FROM public.get_quiz_answer_key('40000000-0000-0000-0000-000000000001') WHERE is_correct) = 1);
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
SET ROLE authenticated;
UPDATE public.short_course_enrollments SET status = 'active'
 WHERE student_id = (SELECT id FROM public.students WHERE profile_id = '00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.ok('7b admin approves enrolment',
  (SELECT status FROM public.short_course_enrollments
    WHERE student_id = (SELECT id FROM public.students WHERE profile_id = '00000000-0000-0000-0000-0000000000b2')) = 'active');
UPDATE public.payment_invoices SET status = 'verified' WHERE invoice_number = 'INV-C';
SELECT pg_temp.ok('7c admin verifies invoice',
  (SELECT status FROM public.payment_invoices WHERE invoice_number = 'INV-C') = 'verified');
UPDATE public.profiles SET role = 'scholar' WHERE id = '00000000-0000-0000-0000-0000000000d1';
SELECT pg_temp.ok('7d admin can change roles',
  (SELECT role FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000d1') = 'scholar');
SELECT pg_temp.ok('7e admin sees all certificates', (SELECT count(*) FROM public.certificates) = 1);
RESET ROLE;

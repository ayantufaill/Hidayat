-- Checks for sql/lms_enrolment_2026-12-18.sql. Runs after the security
-- (and performance) tests in the same database.
\set ON_ERROR_STOP 0
\set QUIET 1
RESET ROLE;
SET SESSION AUTHORIZATION postgres;
\i /sec/lms_enrolment_2026-12-18.sql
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

-- Seed: a free course with one non-preview lecture, a draft free course,
-- a brand-new user with no student record, and a suspended student.
INSERT INTO public.short_courses (id, title, fee, is_free, status, created_by) VALUES
 ('10000000-0000-0000-0000-0000000000f1', 'Free Course', 0, true, 'published', '00000000-0000-0000-0000-0000000000c1'),
 ('10000000-0000-0000-0000-0000000000f2', 'Draft Free', 0, true, 'draft', '00000000-0000-0000-0000-0000000000c1');
INSERT INTO public.course_sections (id, course_id, title) VALUES
 ('20000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f1', 'S');
INSERT INTO public.course_lectures (id, section_id, course_id, title, position, video_url, is_free_preview) VALUES
 ('30000000-0000-0000-0000-0000000000f1', '20000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f1', 'L1', 1, 'https://youtu.be/x', false);
INSERT INTO auth.users (id, email) VALUES
 ('00000000-0000-0000-0000-0000000000e1', 'new@t'),
 ('00000000-0000-0000-0000-0000000000e2', 'susp@t')
ON CONFLICT DO NOTHING;
DELETE FROM public.students WHERE profile_id = '00000000-0000-0000-0000-0000000000e1';
INSERT INTO public.students (profile_id, enrollment_number, status, enrollment_date)
SELECT '00000000-0000-0000-0000-0000000000e2', 'STD-SUSP', 'suspended', current_date
WHERE NOT EXISTS (SELECT 1 FROM public.students WHERE profile_id = '00000000-0000-0000-0000-0000000000e2');
UPDATE public.students SET status = 'suspended' WHERE profile_id = '00000000-0000-0000-0000-0000000000e2';

-- Visitor
SELECT pg_temp.as_user(NULL);
SET ROLE anon;
SELECT pg_temp.blocked('enrol 1: visitor cannot call it',
  $q$SELECT public.enroll_in_free_course('10000000-0000-0000-0000-0000000000f1')$q$);
RESET ROLE;

-- New user with no student record
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
SET ROLE authenticated;
SELECT pg_temp.ok('enrol 2: free course enrols instantly as active',
  public.enroll_in_free_course('10000000-0000-0000-0000-0000000000f1') = 'active');
SELECT pg_temp.ok('enrol 3: student record created',
  public.get_my_student_id() IS NOT NULL);
SELECT pg_temp.ok('enrol 4: second press returns active, no duplicate',
  public.enroll_in_free_course('10000000-0000-0000-0000-0000000000f1') = 'active');
SELECT pg_temp.ok('enrol 5: paid lecture of the free course now visible',
  EXISTS (SELECT 1 FROM public.course_lectures WHERE id = '30000000-0000-0000-0000-0000000000f1'));
SELECT pg_temp.blocked('enrol 6: paid course refused',
  $q$SELECT public.enroll_in_free_course('10000000-0000-0000-0000-000000000001')$q$);
SELECT pg_temp.blocked('enrol 7: draft course refused',
  $q$SELECT public.enroll_in_free_course('10000000-0000-0000-0000-0000000000f2')$q$);
SELECT pg_temp.blocked('enrol 8: unknown course refused',
  $q$SELECT public.enroll_in_free_course('10000000-0000-0000-0000-00000000dead')$q$);
RESET ROLE;
SELECT pg_temp.ok('enrol 9: exactly one student record and one enrolment',
  (SELECT count(*) FROM public.students WHERE profile_id = '00000000-0000-0000-0000-0000000000e1') = 1
  AND (SELECT count(*) FROM public.short_course_enrollments e JOIN public.students s ON s.id = e.student_id
       WHERE s.profile_id = '00000000-0000-0000-0000-0000000000e1') = 1);
SELECT pg_temp.ok('enrol 10: no enrolment created for paid or draft course',
  NOT EXISTS (SELECT 1 FROM public.short_course_enrollments e JOIN public.students s ON s.id = e.student_id
              WHERE s.profile_id = '00000000-0000-0000-0000-0000000000e1'
                AND e.course_id <> '10000000-0000-0000-0000-0000000000f1'));

-- Old flow left a pending enrolment on a free course: it gets activated.
UPDATE public.short_course_enrollments e SET status = 'pending'
FROM public.students s
WHERE s.id = e.student_id AND s.profile_id = '00000000-0000-0000-0000-0000000000e1';
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
SET ROLE authenticated;
SELECT pg_temp.ok('enrol 11: leftover pending free enrolment is activated',
  public.enroll_in_free_course('10000000-0000-0000-0000-0000000000f1') = 'active');
RESET ROLE;

-- Suspended student
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
SET ROLE authenticated;
SELECT pg_temp.blocked('enrol 12: suspended student refused',
  $q$SELECT public.enroll_in_free_course('10000000-0000-0000-0000-0000000000f1')$q$);
RESET ROLE;

-- ─── Duplicate transaction IDs ─────────────────────────────────────────
-- Paid course; student e3 (fresh) and the existing student b2.
RESET ROLE;
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000e3', 'payer@t') ON CONFLICT DO NOTHING;
INSERT INTO public.students (profile_id, enrollment_number, status, enrollment_date)
SELECT '00000000-0000-0000-0000-0000000000e3', 'STD-PAYER', 'active', current_date
WHERE NOT EXISTS (SELECT 1 FROM public.students WHERE profile_id = '00000000-0000-0000-0000-0000000000e3');
INSERT INTO public.short_course_enrollments (course_id, student_id, enrolled_at, status)
SELECT '10000000-0000-0000-0000-000000000001', id, current_date, 'pending'
FROM public.students WHERE profile_id = '00000000-0000-0000-0000-0000000000e3';

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
SET ROLE authenticated;
CREATE OR REPLACE FUNCTION pg_temp.pay(txn text, inv text) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO public.payment_invoices (enrollment_id, student_id, course_id, amount, transaction_id, payment_method, status, invoice_number)
  SELECT e.id, e.student_id, e.course_id, 1000, txn, 'easypaisa', 'pending', inv
  FROM public.short_course_enrollments e
  WHERE e.student_id = public.get_my_student_id() AND e.course_id = '10000000-0000-0000-0000-000000000001'
$f$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO PUBLIC;

SELECT pg_temp.pay('EP-778899', 'INV-T1');
SELECT pg_temp.ok('txn 1: first use of a transaction ID works',
  EXISTS (SELECT 1 FROM public.payment_invoices WHERE invoice_number = 'INV-T1'));
SELECT pg_temp.blocked('txn 2: same ID again refused', $q$SELECT pg_temp.pay('EP-778899', 'INV-T2')$q$);
SELECT pg_temp.blocked('txn 3: same ID with spaces/case refused', $q$SELECT pg_temp.pay(' ep 778899 ', 'INV-T3')$q$);
SELECT pg_temp.blocked('txn 4: too-short ID refused', $q$SELECT pg_temp.pay('12', 'INV-T4')$q$);
RESET ROLE;

-- Staff rejects it: the ID can then be used again (e.g. student typed it on the wrong course).
UPDATE public.payment_invoices SET status = 'rejected' WHERE invoice_number = 'INV-T1';
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
SET ROLE authenticated;
SELECT pg_temp.pay('EP778899', 'INV-T5');
SELECT pg_temp.ok('txn 5: ID reusable after the earlier invoice was rejected',
  EXISTS (SELECT 1 FROM public.payment_invoices WHERE invoice_number = 'INV-T5'));
RESET ROLE;

-- A legacy duplicate (inserted before the trigger) can still be reviewed.
ALTER TABLE public.payment_invoices DISABLE TRIGGER payment_invoices_unique_txn;
INSERT INTO public.payment_invoices (enrollment_id, student_id, course_id, amount, transaction_id, payment_method, status, invoice_number)
SELECT enrollment_id, student_id, course_id, amount, 'EP778899', 'easypaisa', 'pending', 'INV-LEGACY'
FROM public.payment_invoices WHERE invoice_number = 'INV-T5';
ALTER TABLE public.payment_invoices ENABLE TRIGGER payment_invoices_unique_txn;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
SET ROLE authenticated;
UPDATE public.payment_invoices SET status = 'verified' WHERE invoice_number = 'INV-LEGACY';
SELECT pg_temp.ok('txn 6: admin can still verify a legacy duplicate',
  (SELECT status FROM public.payment_invoices WHERE invoice_number = 'INV-LEGACY') = 'verified');
SELECT pg_temp.blocked('txn 7: reviving a rejected invoice with a used ID refused',
  $q$UPDATE public.payment_invoices SET status = 'pending' WHERE invoice_number = 'INV-T1'$q$);
RESET ROLE;

-- Instant enrolment in free courses.
-- Run AFTER sql/lms_security_2026-12-18.sql. Safe to run more than once.
--
-- Before: pressing "Enroll for Free" created a PENDING enrolment that staff
-- had to approve, and the browser tried to create the student record itself
-- (which the database only allows admins to do).
-- Now the browser calls enroll_in_free_course(course_id). The server checks
-- the course is published and free, creates the student record if needed,
-- and enrols the student as ACTIVE straight away. Paid courses still go
-- through payment and staff approval.

BEGIN;

CREATE OR REPLACE FUNCTION public.enroll_in_free_course(p_course_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_course record;
  v_student record;
  v_student_id uuid;
  v_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please log in to enrol' USING ERRCODE = '28000';
  END IF;

  SELECT id, status, fee, is_free INTO v_course
  FROM public.short_courses WHERE id = p_course_id;
  IF NOT FOUND OR v_course.status IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'Course not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (COALESCE(v_course.is_free, false) OR COALESCE(v_course.fee, 0) = 0) THEN
    RAISE EXCEPTION 'This course needs payment before enrolment' USING ERRCODE = '42501';
  END IF;

  -- One student record per account, even if the button is pressed twice.
  PERFORM pg_advisory_xact_lock(hashtext('hidayat_student:' || v_uid::text));

  SELECT id, status INTO v_student
  FROM public.students WHERE profile_id = v_uid
  ORDER BY created_at NULLS LAST LIMIT 1;

  IF FOUND THEN
    IF v_student.status IN ('suspended', 'withdrawn') THEN
      RAISE EXCEPTION 'Your student account is not active. Please contact us.' USING ERRCODE = '42501';
    END IF;
    v_student_id := v_student.id;
  ELSE
    FOR attempt IN 1..5 LOOP
      BEGIN
        INSERT INTO public.students (profile_id, enrollment_number, status, enrollment_date)
        VALUES (
          v_uid,
          'STD-' || to_char(current_date, 'YYYY') || '-' || lpad((floor(random() * 100000000))::bigint::text, 8, '0'),
          'active',
          current_date
        )
        RETURNING id INTO v_student_id;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        IF attempt = 5 THEN RAISE; END IF;  -- enrolment number clash: try another
      END;
    END LOOP;
  END IF;

  -- No ON CONFLICT: production may lack the (course_id, student_id) unique
  -- constraint. The advisory lock above already serialises this user.
  SELECT status INTO v_status
  FROM public.short_course_enrollments
  WHERE course_id = p_course_id AND student_id = v_student_id
  ORDER BY enrolled_at LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.short_course_enrollments (course_id, student_id, enrolled_at, status)
    VALUES (p_course_id, v_student_id, current_date, 'active');
    RETURN 'active';
  END IF;

  -- A pending enrolment left over from the old free-course flow is activated.
  IF v_status = 'pending' THEN
    UPDATE public.short_course_enrollments SET status = 'active'
    WHERE course_id = p_course_id AND student_id = v_student_id AND status = 'pending';
    RETURN 'active';
  END IF;
  RETURN v_status;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enroll_in_free_course(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enroll_in_free_course(uuid) TO authenticated;

-- ─── One payment, one enrolment ────────────────────────────────────────
-- A student could copy someone else's EasyPaisa/NayaPay transaction ID
-- (or reuse their own) to claim a second payment. A transaction ID may now
-- appear on only one invoice that is not rejected. Spaces, dashes and
-- letter case are ignored when comparing. Existing duplicates are left
-- alone (a unique index would fail on them); new ones are refused.

CREATE OR REPLACE FUNCTION public.normalize_transaction_id(p text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT upper(regexp_replace(COALESCE(p, ''), '[\s\-_.]', '', 'g'));
$$;

CREATE INDEX IF NOT EXISTS idx_payment_invoices_txn_normalized
  ON public.payment_invoices (public.normalize_transaction_id(transaction_id));

CREATE OR REPLACE FUNCTION public.trg_payment_invoices_unique_txn()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_txn text := public.normalize_transaction_id(NEW.transaction_id);
BEGIN
  IF NEW.status = 'rejected' THEN RETURN NEW; END IF;
  -- Staff reviewing an existing invoice (pending -> verified) is not
  -- re-checked, so old duplicates do not block the review screen.
  IF TG_OP = 'UPDATE'
     AND NEW.transaction_id IS NOT DISTINCT FROM OLD.transaction_id
     AND OLD.status <> 'rejected' THEN
    RETURN NEW;
  END IF;
  IF length(v_txn) < 4 THEN
    RAISE EXCEPTION 'Please enter the full transaction ID from your payment receipt.' USING ERRCODE = '23514';
  END IF;
  -- Two students submitting the same ID at the same moment: one waits.
  PERFORM pg_advisory_xact_lock(hashtext('hidayat_txn:' || v_txn));
  IF EXISTS (
    SELECT 1 FROM public.payment_invoices i
    WHERE public.normalize_transaction_id(i.transaction_id) = v_txn
      AND i.status <> 'rejected'
      AND i.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'This transaction ID has already been used for another payment. Please check it, or contact us if you think this is a mistake.'
      USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.trg_payment_invoices_unique_txn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS payment_invoices_unique_txn ON public.payment_invoices;
CREATE TRIGGER payment_invoices_unique_txn
  BEFORE INSERT OR UPDATE OF transaction_id, status ON public.payment_invoices
  FOR EACH ROW EXECUTE FUNCTION public.trg_payment_invoices_unique_txn();

COMMIT;

NOTIFY pgrst, 'reload schema';

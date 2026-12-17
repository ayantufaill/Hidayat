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

COMMIT;

NOTIFY pgrst, 'reload schema';

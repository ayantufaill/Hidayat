-- ═══════════════════════════════════════════════════════════════════════
-- LMS security hardening (Module A)                          2026-12-18
--
-- Closes the holes where a logged-in student could:
--   1. enrol themselves as "active" (skip payment), or forge a verified invoice
--   2. read every quiz's correct answers and write their own quiz score
--   3. issue themselves a certificate, and read every student's certificate
--   4. read paid lecture videos/content without being enrolled
--   5. promote their own profile to admin
--
-- Design notes
-- • Production has drifted from combined_migration.sql (e.g. anon can read
--   course_lectures there). So this file never depends on existing policy
--   names: it adds RESTRICTIVE policies, which are ANDed with whatever
--   permissive policies already exist. Whatever else is there, these limits hold.
-- • Grading, progress and certificate issuing move into SECURITY DEFINER
--   functions so the browser can no longer decide them.
-- • Idempotent: safe to run more than once. Run as the postgres role.
-- ═══════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── Helpers ───────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_students_profile_id ON public.students (profile_id);

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.get_my_role() IN ('admin', 'scholar', 'mufti'), false);
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.get_my_role() = 'admin', false);
$$;

-- True when the caller is staff or holds an active/completed enrolment.
CREATE OR REPLACE FUNCTION public.has_course_access(p_course_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_staff() OR EXISTS (
    SELECT 1 FROM public.short_course_enrollments e
    WHERE e.course_id = p_course_id
      AND e.student_id = public.get_my_student_id()
      AND e.status IN ('active', 'completed')
  );
$$;

-- ─── 1. Enrolments and payments ────────────────────────────────────────

DROP POLICY IF EXISTS sec_enrollments_insert ON public.short_course_enrollments;
CREATE POLICY sec_enrollments_insert ON public.short_course_enrollments
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    public.is_staff()
    OR (
      student_id = public.get_my_student_id()
      AND status = 'pending'
      AND completed_at IS NULL
      AND course_completed_at IS NULL
      AND COALESCE(progress_pct, 0) = 0
    )
  );

DROP POLICY IF EXISTS sec_enrollments_update ON public.short_course_enrollments;
CREATE POLICY sec_enrollments_update ON public.short_course_enrollments
  AS RESTRICTIVE FOR UPDATE
  USING (public.is_staff()) WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS sec_enrollments_delete ON public.short_course_enrollments;
CREATE POLICY sec_enrollments_delete ON public.short_course_enrollments
  AS RESTRICTIVE FOR DELETE USING (public.is_staff());

DROP POLICY IF EXISTS sec_invoices_insert ON public.payment_invoices;
CREATE POLICY sec_invoices_insert ON public.payment_invoices
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    public.is_admin()
    OR (
      student_id = public.get_my_student_id()
      AND status = 'pending'
      AND reviewed_at IS NULL
      AND reviewed_by IS NULL
      AND EXISTS (
        SELECT 1 FROM public.short_course_enrollments e
        JOIN public.short_courses c ON c.id = e.course_id
        WHERE e.id = enrollment_id
          AND e.student_id = payment_invoices.student_id
          AND e.course_id = payment_invoices.course_id
          AND payment_invoices.amount = c.fee
      )
    )
  );

DROP POLICY IF EXISTS sec_invoices_update ON public.payment_invoices;
CREATE POLICY sec_invoices_update ON public.payment_invoices
  AS RESTRICTIVE FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS sec_invoices_delete ON public.payment_invoices;
CREATE POLICY sec_invoices_delete ON public.payment_invoices
  AS RESTRICTIVE FOR DELETE USING (public.is_admin());

-- ─── 2. Lecture content ────────────────────────────────────────────────

DROP POLICY IF EXISTS sec_lectures_select ON public.course_lectures;
CREATE POLICY sec_lectures_select ON public.course_lectures
  AS RESTRICTIVE FOR SELECT
  USING (is_free_preview OR public.has_course_access(course_id));

DROP POLICY IF EXISTS sec_lecture_resources_select ON public.lecture_resources;
CREATE POLICY sec_lecture_resources_select ON public.lecture_resources
  AS RESTRICTIVE FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.course_lectures l
    WHERE l.id = lecture_id AND public.has_course_access(l.course_id)
  ));

DROP POLICY IF EXISTS sec_course_resources_select ON public.course_resources;
CREATE POLICY sec_course_resources_select ON public.course_resources
  AS RESTRICTIVE FOR SELECT USING (public.has_course_access(course_id));

-- Public curriculum: every lecture's outline, with video/content only for
-- free previews or callers who have access. Used by the course page.
CREATE OR REPLACE FUNCTION public.get_course_lectures(p_course_id uuid)
RETURNS TABLE (
  id uuid, section_id uuid, title text, "position" integer,
  content_text text, video_url text, duration_minutes integer, is_free_preview boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.id, l.section_id, l.title, l.position,
         CASE WHEN l.is_free_preview OR acc.ok THEN l.content_text END,
         CASE WHEN l.is_free_preview OR acc.ok THEN l.video_url END,
         l.duration_minutes, l.is_free_preview
  FROM public.course_lectures l
  CROSS JOIN (SELECT public.has_course_access(p_course_id) AS ok) acc
  WHERE l.course_id = p_course_id
  ORDER BY l.position;
$$;

-- Lecture completion only for enrolled students, and only for lectures of that course.
DROP POLICY IF EXISTS sec_progress_insert ON public.course_progress;
CREATE POLICY sec_progress_insert ON public.course_progress
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    public.is_staff()
    OR (
      student_id = public.get_my_student_id()
      AND public.has_course_access(course_id)
      AND EXISTS (SELECT 1 FROM public.course_lectures l WHERE l.id = lecture_id AND l.course_id = course_progress.course_id)
    )
  );

-- Same rule for the UPDATE half of the client's upsert (watch progress).
DROP POLICY IF EXISTS sec_progress_update ON public.course_progress;
CREATE POLICY sec_progress_update ON public.course_progress
  AS RESTRICTIVE FOR UPDATE
  USING (public.is_staff() OR student_id = public.get_my_student_id())
  WITH CHECK (
    public.is_staff()
    OR (
      student_id = public.get_my_student_id()
      AND public.has_course_access(course_id)
      AND EXISTS (SELECT 1 FROM public.course_lectures l WHERE l.id = lecture_id AND l.course_id = course_progress.course_id)
    )
  );

-- ─── 3. Quizzes ────────────────────────────────────────────────────────

-- Hide the answer key: students may read every quiz_options column except is_correct.
REVOKE SELECT ON public.quiz_options FROM anon, authenticated;
GRANT SELECT (id, question_id, option_text, position) ON public.quiz_options TO authenticated;

-- Staff read the answer key through this function (quiz builder).
CREATE OR REPLACE FUNCTION public.get_quiz_answer_key(p_quiz_id uuid)
RETURNS TABLE (option_id uuid, is_correct boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT o.id, o.is_correct
    FROM public.quiz_options o
    JOIN public.quiz_questions q ON q.id = o.question_id
    WHERE q.quiz_id = p_quiz_id;
END;
$$;

-- Attempts and answers are written only by submit_quiz_attempt (or staff).
DROP POLICY IF EXISTS sec_attempts_insert ON public.quiz_attempts;
CREATE POLICY sec_attempts_insert ON public.quiz_attempts
  AS RESTRICTIVE FOR INSERT WITH CHECK (public.is_staff());
DROP POLICY IF EXISTS sec_attempts_update ON public.quiz_attempts;
CREATE POLICY sec_attempts_update ON public.quiz_attempts
  AS RESTRICTIVE FOR UPDATE USING (public.is_staff()) WITH CHECK (public.is_staff());
DROP POLICY IF EXISTS sec_attempts_delete ON public.quiz_attempts;
CREATE POLICY sec_attempts_delete ON public.quiz_attempts
  AS RESTRICTIVE FOR DELETE USING (public.is_staff());

DROP POLICY IF EXISTS sec_answers_insert ON public.quiz_answers;
CREATE POLICY sec_answers_insert ON public.quiz_answers
  AS RESTRICTIVE FOR INSERT WITH CHECK (public.is_staff());
DROP POLICY IF EXISTS sec_answers_update ON public.quiz_answers;
CREATE POLICY sec_answers_update ON public.quiz_answers
  AS RESTRICTIVE FOR UPDATE USING (public.is_staff()) WITH CHECK (public.is_staff());
DROP POLICY IF EXISTS sec_answers_delete ON public.quiz_answers;
CREATE POLICY sec_answers_delete ON public.quiz_answers
  AS RESTRICTIVE FOR DELETE USING (public.is_staff());

-- ─── 4. Certificates ───────────────────────────────────────────────────

DROP POLICY IF EXISTS sec_certificates_select ON public.certificates;
CREATE POLICY sec_certificates_select ON public.certificates
  AS RESTRICTIVE FOR SELECT
  USING (public.is_staff() OR student_id = public.get_my_student_id());

DROP POLICY IF EXISTS sec_certificates_insert ON public.certificates;
CREATE POLICY sec_certificates_insert ON public.certificates
  AS RESTRICTIVE FOR INSERT WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS sec_certificates_update ON public.certificates;
CREATE POLICY sec_certificates_update ON public.certificates
  AS RESTRICTIVE FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS sec_certificates_delete ON public.certificates;
CREATE POLICY sec_certificates_delete ON public.certificates
  AS RESTRICTIVE FOR DELETE USING (public.is_admin());

-- Internal: create the certificate if missing. Not callable by clients.
CREATE OR REPLACE FUNCTION public.issue_certificate_internal(p_student_id uuid, p_course_id uuid)
RETURNS public.certificates
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_cert public.certificates;
BEGIN
  SELECT * INTO v_cert FROM public.certificates
   WHERE student_id = p_student_id AND course_id = p_course_id
   ORDER BY issued_at LIMIT 1;
  IF FOUND THEN RETURN v_cert; END IF;

  INSERT INTO public.certificates (
    student_id, course_id, enrollment_id, certificate_number, verification_code,
    student_name, course_title, instructor_name, is_active
  )
  SELECT p_student_id, c.id, e.id,
         public.generate_certificate_number(),
         'HDY' || upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 12)),
         COALESCE(NULLIF(trim(p.full_name), ''), 'Student'),
         c.title,
         COALESCE(NULLIF(trim(ip.full_name), ''), 'Hidayat Academy'),
         true
  FROM public.short_courses c
  JOIN public.students s ON s.id = p_student_id
  LEFT JOIN public.profiles p ON p.id = s.profile_id
  LEFT JOIN public.profiles ip ON ip.id = c.created_by
  LEFT JOIN public.short_course_enrollments e ON e.course_id = c.id AND e.student_id = p_student_id
  WHERE c.id = p_course_id
  RETURNING * INTO v_cert;
  RETURN v_cert;
END;
$$;

-- Student-facing: issue my certificate if I have earned it.
CREATE OR REPLACE FUNCTION public.issue_my_certificate(p_course_id uuid)
RETURNS public.certificates
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_student uuid := public.get_my_student_id();
BEGIN
  IF v_student IS NULL THEN
    RAISE EXCEPTION 'Not a student' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.short_course_enrollments
    WHERE course_id = p_course_id AND student_id = v_student AND status = 'completed'
  ) AND NOT public.check_certificate_eligibility(v_student, p_course_id) THEN
    RAISE EXCEPTION 'Course not completed yet' USING ERRCODE = 'P0001';
  END IF;
  RETURN public.issue_certificate_internal(v_student, p_course_id);
END;
$$;

-- Public verification (the verify page calls this; it was missing in production).
-- signature_valid stays NULL until real signing exists; the page hides that row when NULL.
CREATE OR REPLACE FUNCTION public.verify_certificate_secure(p_code text)
RETURNS TABLE (
  valid boolean, certificate_number text, student_name text, course_title text,
  instructor_name text, issued_at timestamptz, is_active boolean, signature_valid boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.is_active, c.certificate_number, c.student_name, c.course_title,
         c.instructor_name, c.issued_at, c.is_active, NULL::boolean
  FROM public.certificates c
  WHERE c.verification_code = upper(trim(p_code))
  LIMIT 1;
$$;

-- ─── 5. Server-side progress and quiz grading ──────────────────────────

-- Recompute progress the same way the client did:
-- (completed lectures + passed published quizzes) / (lectures + published quizzes).
CREATE OR REPLACE FUNCTION public.refresh_enrollment_progress(p_student_id uuid, p_course_id uuid)
RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_total int; v_done int; v_pct numeric; v_status text;
BEGIN
  SELECT status INTO v_status FROM public.short_course_enrollments
   WHERE course_id = p_course_id AND student_id = p_student_id;
  IF v_status IS NULL OR v_status NOT IN ('active', 'completed') THEN
    RETURN NULL;
  END IF;

  SELECT (SELECT count(*) FROM public.course_lectures WHERE course_id = p_course_id)
       + (SELECT count(*) FROM public.quizzes WHERE course_id = p_course_id AND is_published)
    INTO v_total;
  SELECT (SELECT count(DISTINCT lecture_id) FROM public.course_progress
           WHERE course_id = p_course_id AND student_id = p_student_id AND completed_at IS NOT NULL)
       + (SELECT count(DISTINCT a.quiz_id) FROM public.quiz_attempts a
           JOIN public.quizzes q ON q.id = a.quiz_id
           WHERE q.course_id = p_course_id AND q.is_published AND a.student_id = p_student_id AND a.passed)
    INTO v_done;

  v_pct := CASE WHEN v_total > 0 THEN round(v_done::numeric / v_total * 100, 1) ELSE 0 END;

  UPDATE public.short_course_enrollments
     SET progress_pct = v_pct,
         status = CASE WHEN v_pct >= 100 THEN 'completed' ELSE status END,
         course_completed_at = CASE WHEN v_pct >= 100 THEN COALESCE(course_completed_at, now()) ELSE course_completed_at END
   WHERE course_id = p_course_id AND student_id = p_student_id;

  IF v_pct >= 100 THEN
    PERFORM public.issue_certificate_internal(p_student_id, p_course_id);
  END IF;
  RETURN v_pct;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_course_progress_refresh()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  PERFORM public.refresh_enrollment_progress(r.student_id, r.course_id);
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS course_progress_refresh ON public.course_progress;
CREATE TRIGGER course_progress_refresh
  AFTER INSERT OR DELETE OR UPDATE OF completed_at ON public.course_progress
  FOR EACH ROW EXECUTE FUNCTION public.trg_course_progress_refresh();

-- Grade a quiz on the server. p_answers: {"<question_id>": "<option_id>", ...}
CREATE OR REPLACE FUNCTION public.submit_quiz_attempt(p_quiz_id uuid, p_answers jsonb)
RETURNS TABLE (attempt_id uuid, score numeric, total_points numeric, percentage numeric, passed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_student uuid := public.get_my_student_id();
  v_quiz public.quizzes;
  v_attempt uuid;
  v_total numeric := 0;
  v_earned numeric := 0;
  v_pct numeric;
  v_passed boolean;
  v_used int;
  q record;
  v_sel uuid;
  v_ok boolean;
BEGIN
  IF v_student IS NULL THEN
    RAISE EXCEPTION 'Not a student' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_quiz FROM public.quizzes WHERE id = p_quiz_id AND is_published;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quiz not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.short_course_enrollments
    WHERE course_id = v_quiz.course_id AND student_id = v_student AND status IN ('active', 'completed')
  ) THEN
    RAISE EXCEPTION 'Not enrolled in this course' USING ERRCODE = '42501';
  END IF;

  -- Serialise attempts per student+quiz so the attempt limit cannot be raced.
  PERFORM pg_advisory_xact_lock(hashtext(v_student::text || p_quiz_id::text));
  SELECT count(*) INTO v_used FROM public.quiz_attempts
   WHERE quiz_id = p_quiz_id AND student_id = v_student AND submitted_at IS NOT NULL;
  IF COALESCE(v_quiz.attempts_allowed, 0) > 0 AND v_used >= v_quiz.attempts_allowed THEN
    RAISE EXCEPTION 'No attempts left' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.quiz_attempts (quiz_id, student_id, started_at, submitted_at)
  VALUES (p_quiz_id, v_student, now(), now())
  RETURNING id INTO v_attempt;

  FOR q IN SELECT id, points FROM public.quiz_questions WHERE quiz_id = p_quiz_id LOOP
    v_total := v_total + q.points;
    v_sel := NULL;
    IF jsonb_typeof(p_answers -> q.id::text) = 'string'
       AND (p_answers ->> q.id::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      -- Only accept an option that belongs to this question.
      SELECT o.id INTO v_sel FROM public.quiz_options o
       WHERE o.id = (p_answers ->> q.id::text)::uuid AND o.question_id = q.id;
    END IF;
    SELECT COALESCE(o.is_correct, false) INTO v_ok FROM public.quiz_options o WHERE o.id = v_sel;
    v_ok := COALESCE(v_ok, false);
    IF v_ok THEN v_earned := v_earned + q.points; END IF;

    INSERT INTO public.quiz_answers (attempt_id, question_id, selected_option_id, is_correct, points_earned)
    VALUES (v_attempt, q.id, v_sel, v_ok, CASE WHEN v_ok THEN q.points ELSE 0 END);
  END LOOP;

  v_pct := CASE WHEN v_total > 0 THEN round(v_earned / v_total * 100) ELSE 0 END;
  v_passed := v_pct >= v_quiz.passing_score;

  UPDATE public.quiz_attempts
     SET score = v_earned, percentage = v_pct, passed = v_passed,
         time_spent_seconds = 0
   WHERE id = v_attempt;

  IF v_passed THEN
    PERFORM public.refresh_enrollment_progress(v_student, v_quiz.course_id);
  END IF;

  RETURN QUERY SELECT v_attempt, v_earned, v_total, v_pct, v_passed;
END;
$$;

-- ─── 6. Role escalation guard ──────────────────────────────────────────
-- Only an admin (or the server itself, e.g. service_role / SQL) may set or
-- change a non-student role. Signup metadata like {"role":"admin"} is ignored.

-- Who is really asking? current_user is useless here: signup inserts the
-- profile from handle_new_user(), a SECURITY DEFINER function, so current_user
-- is the owner (postgres). Instead:
--   • API requests carry a JWT role (anon / authenticated / service_role);
--   • the auth service connects as supabase_auth_admin with no JWT;
--   • the SQL console connects as postgres / supabase_admin with no JWT.
CREATE OR REPLACE FUNCTION public.request_is_trusted()
RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
  WITH r AS (
    SELECT COALESCE(
      NULLIF(current_setting('request.jwt.claim.role', true), ''),
      NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
    ) AS jwt_role
  )
  SELECT COALESCE(jwt_role = 'service_role', false)
      OR (jwt_role IS NULL AND session_user IN ('postgres', 'supabase_admin'))
  FROM r;
$$;

CREATE OR REPLACE FUNCTION public.trg_profiles_role_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_privileged boolean;
BEGIN
  -- COALESCE: a NULL here would make every check below silently pass.
  v_privileged := COALESCE(public.request_is_trusted(), false) OR COALESCE(public.is_admin(), false);

  IF TG_OP = 'INSERT' THEN
    IF NOT v_privileged AND COALESCE(NEW.role, 'student') <> 'student' THEN
      NEW.role := 'student';
    END IF;
  ELSIF NEW.role IS DISTINCT FROM OLD.role AND NOT v_privileged THEN
    RAISE EXCEPTION 'Only an admin can change roles' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS profiles_role_guard ON public.profiles;
CREATE TRIGGER profiles_role_guard
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.trg_profiles_role_guard();

-- ─── Function permissions ──────────────────────────────────────────────
-- Internal helpers must not be callable through the API.
REVOKE EXECUTE ON FUNCTION public.issue_certificate_internal(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_enrollment_progress(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_course_progress_refresh() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_profiles_role_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_is_trusted() TO PUBLIC;

REVOKE EXECUTE ON FUNCTION public.submit_quiz_attempt(uuid, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.issue_my_certificate(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_quiz_answer_key(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_quiz_attempt(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_my_certificate(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_quiz_answer_key(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_course_lectures(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_certificate_secure(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_staff(), public.is_admin(), public.has_course_access(uuid) TO anon, authenticated;

-- Tell PostgREST about the new functions.
NOTIFY pgrst, 'reload schema';

COMMIT;

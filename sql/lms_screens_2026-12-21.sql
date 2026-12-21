-- One server function per LMS screen (PRD workstream 3).
-- Run AFTER lms_security, lms_performance and lms_enrolment. Safe to re-run.
--
-- get_student_dashboard(): everything the student dashboard shows, in one
-- request instead of about seven (three of them one after another). Returns
-- only the caller's own data.

BEGIN;

-- ─── Partly watched lectures must not count as completed ───────────────
-- The repository schema makes course_progress.completed_at NOT NULL with
-- DEFAULT now(), so saving "25% watched" (which sends no completed_at)
-- would mark the lecture complete. The app treats NULL as "not finished
-- yet". If production already allows NULL, these statements change nothing.
ALTER TABLE public.course_progress ALTER COLUMN completed_at DROP NOT NULL;
ALTER TABLE public.course_progress ALTER COLUMN completed_at DROP DEFAULT;

CREATE OR REPLACE FUNCTION public.get_student_dashboard()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (
    SELECT public.get_my_student_id() AS sid
  ),
  enr AS (
    SELECT e.id, e.status, e.enrolled_at, e.completed_at, e.course_completed_at,
           e.progress_pct, e.course_id
    FROM public.short_course_enrollments e, me
    WHERE e.student_id = me.sid AND e.status IN ('active', 'completed')
  ),
  lecture_totals AS (
    SELECT l.course_id, count(*) AS total
    FROM public.course_lectures l
    WHERE l.course_id IN (SELECT course_id FROM enr)
    GROUP BY l.course_id
  ),
  done AS (
    SELECT p.course_id, count(*) AS completed
    FROM public.course_progress p, me
    WHERE p.student_id = me.sid AND p.completed_at IS NOT NULL
      AND p.course_id IN (SELECT course_id FROM enr)
    GROUP BY p.course_id
  ),
  rows AS (
    SELECT enr.*,
           CASE
             WHEN COALESCE(t.total, 0) > 0 THEN round(COALESCE(d.completed, 0) * 100.0 / t.total)
             WHEN enr.status = 'completed' THEN 100
             ELSE COALESCE(enr.progress_pct, 0)
           END AS progress,
           jsonb_build_object(
             'id', c.id, 'title', c.title, 'subtitle', c.subtitle,
             'thumbnail_url', c.thumbnail_url, 'level', c.level, 'category', c.category,
             'profiles', jsonb_build_object('full_name', pr.full_name)
           ) AS course
    FROM enr
    JOIN public.short_courses c ON c.id = enr.course_id
    LEFT JOIN public.profiles pr ON pr.id = c.created_by
    LEFT JOIN lecture_totals t ON t.course_id = enr.course_id
    LEFT JOIN done d ON d.course_id = enr.course_id
  )
  SELECT jsonb_build_object(
    'student_id', (SELECT sid FROM me),
    'active', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', r.id, 'status', r.status, 'enrolled_at', r.enrolled_at,
               'course_id', r.course_id, 'progress', r.progress, 'course', r.course)
             ORDER BY r.enrolled_at DESC)
      FROM rows r WHERE r.status = 'active'), '[]'::jsonb),
    'completed', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', r.id, 'status', r.status, 'enrolled_at', r.enrolled_at,
               'completed_at', COALESCE(r.course_completed_at, r.completed_at),
               'course_id', r.course_id, 'progress', r.progress, 'course', r.course)
             ORDER BY r.enrolled_at DESC)
      FROM rows r WHERE r.status = 'completed'), '[]'::jsonb),
    'certificates', COALESCE((
      SELECT jsonb_agg(x ORDER BY x->>'issued_at' DESC) FROM (
        SELECT jsonb_build_object('id', ce.id, 'certificate_number', ce.certificate_number,
                                  'course_title', ce.course_title, 'issued_at', ce.issued_at,
                                  'pdf_url', ce.pdf_url) AS x
        FROM public.certificates ce, me
        WHERE ce.student_id = me.sid
        ORDER BY ce.issued_at DESC LIMIT 10) s), '[]'::jsonb),
    -- Only finished lectures count as activity (partly watched ones have no
    -- completion date and used to show as "Invalid Date").
    'activity', COALESCE((
      SELECT jsonb_agg(x ORDER BY x->>'completed_at' DESC) FROM (
        SELECT jsonb_build_object(
                 'id', p.id, 'completed_at', p.completed_at,
                 'course_lectures', jsonb_build_object('title', l.title, 'course_id', l.course_id),
                 'short_courses', jsonb_build_object('title', c.title)) AS x
        FROM public.course_progress p
        JOIN me ON p.student_id = me.sid
        JOIN public.course_lectures l ON l.id = p.lecture_id
        JOIN public.short_courses c ON c.id = p.course_id
        WHERE p.completed_at IS NOT NULL
        ORDER BY p.completed_at DESC LIMIT 5) s), '[]'::jsonb),
    'continue', (
      SELECT jsonb_build_object(
               'lectureTitle', l.title, 'courseTitle', c.title, 'courseId', c.id,
               'watchPercent', p.watch_percent,
               'course', jsonb_build_object('id', c.id, 'title', c.title, 'thumbnail_url', c.thumbnail_url))
      FROM public.course_progress p
      JOIN me ON p.student_id = me.sid
      JOIN public.course_lectures l ON l.id = p.lecture_id
      JOIN public.short_courses c ON c.id = p.course_id
      WHERE p.completed_at IS NULL AND COALESCE(p.watch_percent, 0) > 0
      ORDER BY p.created_at DESC LIMIT 1)
  )
$$;

REVOKE EXECUTE ON FUNCTION public.get_student_dashboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_student_dashboard() TO authenticated;

-- ─── Admin: course enrolments, one page at a time ──────────────────────
-- Staff only. 50 rows per page (max 200), optional status filter and
-- search by student name or enrolment number. Each row carries its latest
-- invoice, certificate, and a flag when the invoice's transaction ID is
-- also on another live invoice (needs lms_enrolment_2026-12-18.sql).

CREATE OR REPLACE FUNCTION public.admin_list_enrollments(
  p_course_id uuid,
  p_status text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit int DEFAULT 50,
  p_offset int DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_limit int := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_offset int := GREATEST(COALESCE(p_offset, 0), 0);
  v_search text := NULLIF(btrim(COALESCE(p_search, '')), '');
  v_result jsonb;
BEGIN
  IF NOT COALESCE(public.is_staff(), false) THEN
    RAISE EXCEPTION 'Only staff can view enrolments' USING ERRCODE = '42501';
  END IF;

  WITH base AS (
    SELECT e.id, e.enrolled_at, e.payment_ref, e.status, e.completed_at,
           s.id AS student_id, s.enrollment_number, p.full_name
    FROM public.short_course_enrollments e
    JOIN public.students s ON s.id = e.student_id
    LEFT JOIN public.profiles p ON p.id = s.profile_id
    WHERE e.course_id = p_course_id
  ),
  filtered AS (
    SELECT * FROM base
    WHERE (p_status IS NULL OR status = p_status)
      AND (v_search IS NULL
           OR full_name ILIKE '%' || v_search || '%'
           OR enrollment_number ILIKE '%' || v_search || '%')
  ),
  page AS (
    SELECT * FROM filtered
    ORDER BY (status = 'pending') DESC, enrolled_at DESC, id
    LIMIT v_limit OFFSET v_offset
  )
  SELECT jsonb_build_object(
    'counts', (SELECT jsonb_build_object(
                 'total', count(*),
                 'pending', count(*) FILTER (WHERE status = 'pending'),
                 'active', count(*) FILTER (WHERE status = 'active'),
                 'completed', count(*) FILTER (WHERE status = 'completed'))
               FROM base),
    'matching', (SELECT count(*) FROM filtered),
    'rows', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', pg.id, 'enrolled_at', pg.enrolled_at, 'payment_ref', pg.payment_ref,
               'status', pg.status, 'completed_at', pg.completed_at,
               'students', jsonb_build_object('id', pg.student_id, 'enrollment_number', pg.enrollment_number,
                                              'profiles', jsonb_build_object('full_name', pg.full_name)),
               'invoice', inv.j,
               'duplicate_txn', COALESCE(inv.dup, false),
               'certificate', cert.j)
             ORDER BY (pg.status = 'pending') DESC, pg.enrolled_at DESC, pg.id)
      FROM page pg
      LEFT JOIN LATERAL (
        SELECT to_jsonb(i) AS j,
               EXISTS (SELECT 1 FROM public.payment_invoices o
                       WHERE o.id <> i.id AND o.status <> 'rejected' AND i.status <> 'rejected'
                         AND public.normalize_transaction_id(o.transaction_id)
                           = public.normalize_transaction_id(i.transaction_id)) AS dup
        FROM public.payment_invoices i
        WHERE i.enrollment_id = pg.id
        ORDER BY i.submitted_at DESC LIMIT 1
      ) inv ON true
      LEFT JOIN LATERAL (
        SELECT jsonb_build_object('id', c.id, 'certificate_number', c.certificate_number,
                                  'student_name', c.student_name, 'issued_at', c.issued_at,
                                  'is_active', c.is_active) AS j
        FROM public.certificates c
        WHERE c.student_id = pg.student_id AND c.course_id = p_course_id
        ORDER BY c.issued_at DESC LIMIT 1
      ) cert ON true
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ─── Admin: approve many pending enrolments at once ────────────────────
-- Admin only (it also verifies payments). Activates the pending enrolments
-- given and verifies their pending invoices, in one transaction. Rows whose
-- transaction ID is also on another live invoice are skipped for a manual
-- look. At most 500 per call.

CREATE OR REPLACE FUNCTION public.admin_approve_enrollments(p_enrollment_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ids uuid[];
  v_dupes uuid[];
  v_approved int;
BEGIN
  IF NOT COALESCE(public.is_admin(), false) THEN
    RAISE EXCEPTION 'Only an admin can approve payments' USING ERRCODE = '42501';
  END IF;
  IF p_enrollment_ids IS NULL OR cardinality(p_enrollment_ids) = 0 THEN
    RETURN jsonb_build_object('approved', 0, 'skipped_duplicates', 0);
  END IF;
  IF cardinality(p_enrollment_ids) > 500 THEN
    RAISE EXCEPTION 'Approve at most 500 enrolments at a time' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT i.enrollment_id), '{}') INTO v_dupes
  FROM public.payment_invoices i
  WHERE i.enrollment_id = ANY (p_enrollment_ids) AND i.status = 'pending'
    AND EXISTS (SELECT 1 FROM public.payment_invoices o
                WHERE o.id <> i.id AND o.status <> 'rejected'
                  AND public.normalize_transaction_id(o.transaction_id)
                    = public.normalize_transaction_id(i.transaction_id));

  WITH upd AS (
    UPDATE public.short_course_enrollments e
    SET status = 'active'
    WHERE e.id = ANY (p_enrollment_ids) AND e.status = 'pending'
      AND NOT (e.id = ANY (v_dupes))
    RETURNING e.id
  )
  SELECT COALESCE(array_agg(id), '{}') INTO v_ids FROM upd;
  v_approved := cardinality(v_ids);

  UPDATE public.payment_invoices
  SET status = 'verified', reviewed_at = now(), reviewed_by = auth.uid()
  WHERE enrollment_id = ANY (v_ids) AND status = 'pending';

  RETURN jsonb_build_object('approved', v_approved, 'skipped_duplicates', cardinality(v_dupes));
END;
$$;

-- ─── Admin: find a student to enrol by hand ────────────────────────────
-- Replaces loading every student into a dropdown. Staff only; at least two
-- characters; 20 results; students already in the course are left out.

CREATE OR REPLACE FUNCTION public.admin_search_students(p_course_id uuid, p_query text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_q text := btrim(COALESCE(p_query, ''));
BEGIN
  IF NOT COALESCE(public.is_staff(), false) THEN
    RAISE EXCEPTION 'Only staff can search students' USING ERRCODE = '42501';
  END IF;
  IF length(v_q) < 2 THEN RETURN '[]'::jsonb; END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(x) FROM (
      SELECT jsonb_build_object('id', s.id, 'enrollment_number', s.enrollment_number,
                                'profiles', jsonb_build_object('full_name', p.full_name)) AS x
      FROM public.students s
      LEFT JOIN public.profiles p ON p.id = s.profile_id
      WHERE s.status = 'active'
        AND (p.full_name ILIKE '%' || v_q || '%' OR s.enrollment_number ILIKE '%' || v_q || '%')
        AND NOT EXISTS (SELECT 1 FROM public.short_course_enrollments e
                        WHERE e.student_id = s.id AND e.course_id = p_course_id)
      ORDER BY p.full_name NULLS LAST, s.enrollment_number
      LIMIT 20) t), '[]'::jsonb);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_list_enrollments(uuid, text, text, int, int) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_approve_enrollments(uuid[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_search_students(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_enrollments(uuid, text, text, int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_approve_enrollments(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_search_students(uuid, text) TO authenticated;


-- ─── Admin: add a scholar or mufti ─────────────────────────────────────
-- Replaces the browser doing signUp + profile upsert + scholars insert as
-- three separate steps. That flow had two bugs: when the email was already
-- registered it looked up the ADMIN's own profile and changed the admin's
-- role to scholar; and when sign-up auto-confirms, the browser switched to
-- the new user's session halfway through, so the role change was refused.
--
-- This function does the role change and the scholars row in one
-- transaction, admin only. If no account exists for the email it returns
-- {"status":"no_account"}; the admin screen then creates the account (with
-- a separate client that does not touch the admin's session) and calls
-- again. It never changes an admin account.
CREATE OR REPLACE FUNCTION public.admin_add_scholar(
  p_email             text,
  p_full_name         text,
  p_role              text    DEFAULT 'scholar',
  p_title             text    DEFAULT NULL,
  p_bio               text    DEFAULT NULL,
  p_qualifications    text[]  DEFAULT '{}',
  p_specializations   text[]  DEFAULT '{}',
  p_contact           jsonb   DEFAULT '{}'::jsonb,
  p_employment_status text    DEFAULT 'active'
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email   text := lower(btrim(COALESCE(p_email, '')));
  v_name    text := btrim(COALESCE(p_full_name, ''));
  v_uid     uuid;
  v_current text;
  v_scholar uuid;
  v_status  text;
BEGIN
  IF NOT COALESCE(public.is_admin(), false) THEN
    RAISE EXCEPTION 'Only an admin can add scholars' USING ERRCODE = '42501';
  END IF;
  IF v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' OR length(v_email) > 320 THEN
    RAISE EXCEPTION 'Enter a valid email address' USING ERRCODE = '22023';
  END IF;
  IF v_name = '' OR length(v_name) > 200 THEN
    RAISE EXCEPTION 'Enter the scholar''s full name (up to 200 characters)' USING ERRCODE = '22023';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('scholar', 'mufti') THEN
    RAISE EXCEPTION 'Role must be scholar or mufti' USING ERRCODE = '22023';
  END IF;
  IF p_employment_status IS NULL OR p_employment_status NOT IN ('active', 'inactive') THEN
    RAISE EXCEPTION 'Status must be active or inactive' USING ERRCODE = '22023';
  END IF;
  IF p_contact IS NOT NULL AND jsonb_typeof(p_contact) <> 'object' THEN
    RAISE EXCEPTION 'Contact details are not valid' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_uid FROM auth.users WHERE lower(email) = v_email LIMIT 1;
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('status', 'no_account');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('admin_add_scholar:' || v_uid::text, 0));

  SELECT role INTO v_current FROM public.profiles WHERE id = v_uid;
  IF v_current = 'admin' THEN
    RAISE EXCEPTION 'This email belongs to an admin account. Its role was not changed.' USING ERRCODE = '22023';
  END IF;

  IF NOT FOUND THEN
    INSERT INTO public.profiles (id, role, full_name, first_name, last_name)
    VALUES (v_uid, p_role, v_name, split_part(v_name, ' ', 1),
            NULLIF(btrim(substr(v_name, length(split_part(v_name, ' ', 1)) + 1)), ''));
  ELSE
    UPDATE public.profiles
       SET role = p_role, full_name = v_name,
           first_name = split_part(v_name, ' ', 1),
           last_name = NULLIF(btrim(substr(v_name, length(split_part(v_name, ' ', 1)) + 1)), '')
     WHERE id = v_uid;
  END IF;

  SELECT id INTO v_scholar FROM public.scholars WHERE profile_id = v_uid ORDER BY created_at LIMIT 1;
  IF v_scholar IS NULL THEN
    INSERT INTO public.scholars (profile_id, title, bio, qualifications, specializations, contact_info, employment_status)
    VALUES (v_uid, NULLIF(btrim(p_title), ''), NULLIF(btrim(p_bio), ''),
            COALESCE(p_qualifications, '{}'), COALESCE(p_specializations, '{}'),
            COALESCE(p_contact, '{}'::jsonb), p_employment_status)
    RETURNING id INTO v_scholar;
    v_status := 'created';
  ELSE
    UPDATE public.scholars
       SET title = NULLIF(btrim(p_title), ''), bio = NULLIF(btrim(p_bio), ''),
           qualifications = COALESCE(p_qualifications, '{}'),
           specializations = COALESCE(p_specializations, '{}'),
           contact_info = COALESCE(p_contact, '{}'::jsonb),
           employment_status = p_employment_status
     WHERE id = v_scholar;
    v_status := 'updated';
  END IF;

  RETURN jsonb_build_object('status', v_status, 'profile_id', v_uid, 'scholar_id', v_scholar);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_add_scholar(text, text, text, text, text, text[], text[], jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_add_scholar(text, text, text, text, text, text[], text[], jsonb, text) TO authenticated;

-- ─── Request time limits ───────────────────────────────────────────────
-- One slow query must not hold a database connection for minutes while
-- thousands of students wait. PostgREST (v12+) applies these per request.
-- Hosted Supabase already uses 3s for visitors and 8s for signed-in users;
-- a limit already set on the server is left as it is.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('anon', '3s'), ('authenticated', '8s')) AS t(role_name, limit_value) LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r.role_name)
       AND NOT EXISTS (
         SELECT 1 FROM pg_db_role_setting s JOIN pg_roles ro ON ro.oid = s.setrole
          WHERE ro.rolname = r.role_name AND s.setdatabase = 0
            AND EXISTS (SELECT 1 FROM unnest(s.setconfig) c WHERE c LIKE 'statement_timeout=%'))
    THEN
      EXECUTE format('ALTER ROLE %I SET statement_timeout = %L', r.role_name, r.limit_value);
      RAISE NOTICE 'statement_timeout for % set to %', r.role_name, r.limit_value;
    ELSE
      RAISE NOTICE 'statement_timeout for % left unchanged', r.role_name;
    END IF;
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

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

COMMIT;

NOTIFY pgrst, 'reload schema';

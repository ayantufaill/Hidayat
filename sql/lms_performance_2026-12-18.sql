-- LMS database performance: row-level security and indexes.
-- Run AFTER sql/lms_security_2026-12-18.sql. Safe to run more than once.
--
-- 1. Row-level security policies call helpers such as get_my_role(),
--    get_my_student_id() and auth.uid(). Written bare, Postgres runs them once
--    PER ROW (they are SECURITY DEFINER, so they are never inlined): a student
--    dashboard reading 5,000 progress rows runs ~10,000 extra lookups.
--    Written as (SELECT fn()), Postgres runs them once per query.
--    This is the fix Supabase's own performance advisor recommends
--    ("auth_rls_initplan"). The value is the same for the whole query, so
--    nobody gains or loses access.
--
--    Production policies differ from the repository, so instead of
--    re-creating policies by name this rewrites whatever policies exist,
--    using their current text from pg_policies.
--
-- 2. Indexes for the admin payment and enrolment queues and lecture order.

BEGIN;

-- ─── Lecture access check once per query, not once per row ─────────────
-- has_course_access(course_id) runs a lookup for every lecture row
-- (1.7 s for 40,000 rows in our test). The same rule, written as
-- "course is in my list of enrolled courses", is worked out once per query.
-- Same access as before: staff, free previews, or an active/completed
-- enrolment. These replace policies created by lms_security_2026-12-18.sql.

CREATE OR REPLACE FUNCTION public.my_accessible_course_ids()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(array_agg(e.course_id), '{}')
  FROM public.short_course_enrollments e
  WHERE e.student_id = public.get_my_student_id()
    AND e.status IN ('active', 'completed');
$$;
REVOKE EXECUTE ON FUNCTION public.my_accessible_course_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_accessible_course_ids() TO anon, authenticated;

DROP POLICY IF EXISTS sec_lectures_select ON public.course_lectures;
CREATE POLICY sec_lectures_select ON public.course_lectures
  AS RESTRICTIVE FOR SELECT
  USING (
    is_free_preview
    OR (SELECT public.is_staff())
    OR course_id = ANY ((SELECT public.my_accessible_course_ids())::uuid[])
  );

DROP POLICY IF EXISTS sec_lecture_resources_select ON public.lecture_resources;
CREATE POLICY sec_lecture_resources_select ON public.lecture_resources
  AS RESTRICTIVE FOR SELECT
  USING (
    (SELECT public.is_staff())
    OR EXISTS (
      SELECT 1 FROM public.course_lectures l
      WHERE l.id = lecture_id
        AND l.course_id = ANY ((SELECT public.my_accessible_course_ids())::uuid[])
    )
  );

DROP POLICY IF EXISTS sec_course_resources_select ON public.course_resources;
CREATE POLICY sec_course_resources_select ON public.course_resources
  AS RESTRICTIVE FOR SELECT
  USING (
    (SELECT public.is_staff())
    OR course_id = ANY ((SELECT public.my_accessible_course_ids())::uuid[])
  );

-- ─── Other policies: wrap per-row helper calls ─────────────────────────

-- Wrap zero-argument auth helpers in (SELECT ...). Calls already wrapped are
-- left alone, so the function is idempotent.
CREATE OR REPLACE FUNCTION pg_temp.wrap_rls_calls(expr text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(
           regexp_replace(
             expr,
             '(?<!SELECT )(?<![\w.])auth\.(uid|role|jwt)\(\)',
             '( SELECT auth.\1() )', 'g'),
           '(?<!SELECT )(?<![\w.])(public\.)?(get_my_role|get_my_student_id|is_staff|is_admin)\(\)',
           '( SELECT public.\2() )', 'g')
$$;

-- Count policy-recursion errors (SQLSTATE 42P17) that API users would hit.
-- EXPLAIN applies row-level security without running anything, so this
-- reads and changes no data. Postgres refuses a policy on table T that has a
-- subquery when T is read from inside one of its own policies, so wrapping a
-- call in (SELECT ...) can break a table whose policies read that same table
-- (profiles does this in the repository; production may have others).
CREATE OR REPLACE FUNCTION pg_temp.rls_recursion_errors()
RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  t record;
  r text;
  col text;
  stmt text;
  n int := 0;
BEGIN
  FOR t IN
    SELECT c.oid, c.relname
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
  LOOP
    SELECT quote_ident(attname) INTO col
    FROM pg_attribute
    WHERE attrelid = t.oid AND attnum > 0 AND NOT attisdropped
    ORDER BY attnum LIMIT 1;

    FOREACH r IN ARRAY ARRAY['authenticated', 'anon'] LOOP
      FOREACH stmt IN ARRAY ARRAY[
        format('EXPLAIN SELECT 1 FROM public.%I', t.relname),
        format('EXPLAIN UPDATE public.%I SET %s = %s', t.relname, col, col),
        format('EXPLAIN DELETE FROM public.%I', t.relname),
        format('EXPLAIN INSERT INTO public.%I SELECT * FROM public.%I', t.relname, t.relname)
      ] LOOP
        BEGIN
          EXECUTE format('SET LOCAL ROLE %I', r);
          EXECUTE stmt;
          RESET ROLE;
        EXCEPTION
          WHEN invalid_object_definition THEN n := n + 1;  -- 42P17: recursion
          WHEN OTHERS THEN NULL;  -- e.g. no privilege: not what we measure
        END;
      END LOOP;
    END LOOP;
  END LOOP;
  RETURN n;
END $$;

-- Rewrite one table's policies; returns how many changed.
CREATE OR REPLACE FUNCTION pg_temp.wrap_table_policies(p_table name)
RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  p record;
  new_qual text;
  new_check text;
  stmt text;
  changed int := 0;
BEGIN
  FOR p IN
    SELECT policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = p_table
  LOOP
    new_qual := pg_temp.wrap_rls_calls(p.qual);
    new_check := pg_temp.wrap_rls_calls(p.with_check);
    CONTINUE WHEN new_qual IS NOT DISTINCT FROM p.qual
              AND new_check IS NOT DISTINCT FROM p.with_check;

    stmt := format('ALTER POLICY %I ON public.%I', p.policyname, p_table);
    IF new_qual IS DISTINCT FROM p.qual THEN
      stmt := stmt || ' USING (' || new_qual || ')';
    END IF;
    IF new_check IS DISTINCT FROM p.with_check THEN
      stmt := stmt || ' WITH CHECK (' || new_check || ')';
    END IF;
    EXECUTE stmt;
    changed := changed + 1;
  END LOOP;
  RETURN changed;
END $$;

-- Table by table: keep a rewrite only if it causes no new recursion error
-- for any table; otherwise undo that table's rewrite and leave it as it was.
DO $$
DECLARE
  baseline int;
  tbl name;
  n int;
  changed int := 0;
  skipped text[] := '{}';
  r text;
BEGIN
  -- The safety check needs to act as anon and authenticated. If it cannot,
  -- it would silently find nothing, so stop instead of rewriting blind.
  FOREACH r IN ARRAY ARRAY['authenticated', 'anon'] LOOP
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', r);
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'lms_performance: cannot switch to role % (%). Run this file as postgres or supabase_admin.', r, SQLERRM;
    END;
  END LOOP;

  baseline := pg_temp.rls_recursion_errors();
  FOR tbl IN
    SELECT DISTINCT tablename FROM pg_policies WHERE schemaname = 'public' ORDER BY 1
  LOOP
    BEGIN
      n := pg_temp.wrap_table_policies(tbl);
      IF n > 0 AND pg_temp.rls_recursion_errors() > baseline THEN
        RAISE EXCEPTION 'lms_performance_skip';
      END IF;
      changed := changed + n;
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM <> 'lms_performance_skip' THEN RAISE; END IF;
      skipped := skipped || tbl::text;
    END;
  END LOOP;
  RAISE NOTICE 'lms_performance: % policies rewritten; left unchanged to avoid policy recursion: %',
    changed, CASE WHEN cardinality(skipped) = 0 THEN 'none' ELSE array_to_string(skipped, ', ') END;
END $$;

-- ─── Indexes ───────────────────────────────────────────────────────────
-- Tables are small today, so plain CREATE INDEX (brief lock) is fine.

-- Admin payment review queue: pending invoices, newest first.
CREATE INDEX IF NOT EXISTS idx_payment_invoices_status_submitted
  ON public.payment_invoices (status, submitted_at DESC);

-- Admin enrolment list filtered by status, newest first.
CREATE INDEX IF NOT EXISTS idx_enrollments_status_enrolled
  ON public.short_course_enrollments (status, enrolled_at DESC);

-- Course outline in lecture order.
CREATE INDEX IF NOT EXISTS idx_course_lectures_course_position
  ON public.course_lectures (course_id, position);

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ═══════════════════════════════════════════════════════════════
-- Fatwa module: database fixes (2026-11-16)
--
-- NOT APPLIED ANYWHERE. Review, run on staging, then production.
-- Production has drifted from combined_migration.sql. Checked on
-- 2026-11-16 with the public key: fatwas.id is uuid, the slug column is
-- empty for all 50,206 rows, and the search functions return uuid ids
-- (unlike the bigint versions in the migration file). Run PART 0 first
-- and read its output before running the rest.
--
-- Everything below is idempotent (DROP ... IF EXISTS before CREATE).
-- Nothing here deletes or rewrites data.
-- ═══════════════════════════════════════════════════════════════


-- ───────────────────────────────────────────────────────────────
-- PART 0: Read-only checks. Run these alone first.
-- ───────────────────────────────────────────────────────────────

-- 0.1 Column types of the library table.
-- SELECT column_name, data_type FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'fatwas'
--    AND column_name IN ('id', 'created_at', 'fatwa_number', 'slug');

-- 0.2 Signatures of the functions PART 5 revokes (they differ from the migration file).
-- SELECT oid::regprocedure FROM pg_proc
--  WHERE pronamespace = 'public'::regnamespace
--    AND proname IN ('search_cache_set', 'search_cache_get', 'search_cache_cleanup',
--                    'log_search_query', 'log_search_click', 'increment_fatwa_view');

-- 0.3 Is submit_fatwa_question SECURITY DEFINER? (prosecdef = true)
--     If false, it inserts as the user and PART 1's insert policy applies to it.
-- SELECT proname, prosecdef, pg_get_functiondef(oid)
--   FROM pg_proc WHERE proname IN ('submit_fatwa_question', 'validate_import_batch')
--    AND pronamespace = 'public'::regnamespace;

-- 0.4 Current policies on the fatwa tables (compare with this file).
-- SELECT tablename, policyname, cmd, roles, qual, with_check FROM pg_policies
--  WHERE schemaname = 'public'
--    AND tablename IN ('fatwas', 'fatwa_questions', 'fatwa_responses',
--                      'fatwa_audit_log', 'moderation_log', 'user_bookmarks')
--  ORDER BY tablename, policyname;

-- 0.5 Analytics RPCs (not in the repo). Each must check the caller's role.
-- SELECT proname, prosecdef FROM pg_proc
--  WHERE proname LIKE 'get_search_analytics_%' AND pronamespace = 'public'::regnamespace;


-- ───────────────────────────────────────────────────────────────
-- PART 1: Question submission cannot skip the workflow
-- Today any logged-in user can insert a question that is already
-- 'published', 'approved', or assigned to a mufti.
-- ───────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "fatwa_questions_insert" ON public.fatwa_questions;
CREATE POLICY "fatwa_questions_insert" ON public.fatwa_questions
  FOR INSERT TO authenticated
  WITH CHECK (
    submitted_by = (SELECT auth.uid())
    AND status = 'pending'
    AND assigned_mufti IS NULL
    AND published_at IS NULL
    AND moderation_status = 'pending_review'
    AND is_deleted = false
    AND flag_count = 0
  );


-- ───────────────────────────────────────────────────────────────
-- PART 2: Questioners' private text is not public
-- Today anonymous visitors can read every published row of
-- fatwa_questions, including `context` (often personal details) and
-- `submitted_by`, even when the fatwa was published "anonymized".
-- The public library reads the `fatwas` table, not this one, so
-- nothing on the site depends on public access here.
-- ───────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "public_read_published_fatwas" ON public.fatwa_questions;
DROP POLICY IF EXISTS "fatwa_questions_select" ON public.fatwa_questions;
CREATE POLICY "fatwa_questions_select" ON public.fatwa_questions
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_my_role()) IN ('admin', 'mufti')
    OR submitted_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "fatwa_responses_select" ON public.fatwa_responses;
CREATE POLICY "fatwa_responses_select" ON public.fatwa_responses
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_my_role()) IN ('admin', 'mufti')
    OR EXISTS (
      SELECT 1 FROM public.fatwa_questions fq
       WHERE fq.id = question_id AND fq.submitted_by = (SELECT auth.uid())
    )
  );


-- ───────────────────────────────────────────────────────────────
-- PART 3: Staff writes the editor needs, owned by the writer
-- The editor edits and deletes answers, but the migration has no
-- UPDATE/DELETE policy on fatwa_responses, so those calls change 0 rows.
-- Inserts and log rows must carry the caller's own id.
-- ───────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "fatwa_responses_insert" ON public.fatwa_responses;
CREATE POLICY "fatwa_responses_insert" ON public.fatwa_responses
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_my_role()) IN ('admin', 'mufti')
    AND mufti_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "fatwa_responses_update" ON public.fatwa_responses;
CREATE POLICY "fatwa_responses_update" ON public.fatwa_responses
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.get_my_role()) = 'admin'
    OR ((SELECT public.get_my_role()) = 'mufti' AND mufti_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    (SELECT public.get_my_role()) = 'admin'
    OR ((SELECT public.get_my_role()) = 'mufti' AND mufti_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "fatwa_responses_delete" ON public.fatwa_responses;
CREATE POLICY "fatwa_responses_delete" ON public.fatwa_responses
  FOR DELETE TO authenticated
  USING (
    (SELECT public.get_my_role()) = 'admin'
    OR ((SELECT public.get_my_role()) = 'mufti' AND mufti_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "fatwa_audit_log_insert" ON public.fatwa_audit_log;
CREATE POLICY "fatwa_audit_log_insert" ON public.fatwa_audit_log
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_my_role()) IN ('admin', 'mufti')
    AND actor_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "moderation_log_insert" ON public.moderation_log;
CREATE POLICY "moderation_log_insert" ON public.moderation_log
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_my_role()) IN ('admin', 'mufti')
    AND actor_id = (SELECT auth.uid())
  );


-- ───────────────────────────────────────────────────────────────
-- PART 4: Admins can write the library (bulk import)
-- The migration only has SELECT policies on `fatwas`, so Bulk Import's
-- inserts are refused. Skip this part if 0.4 shows an admin write
-- policy already exists in production.
-- ───────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "fatwas_admin_write" ON public.fatwas;
CREATE POLICY "fatwas_admin_write" ON public.fatwas
  FOR ALL TO authenticated
  USING ((SELECT public.get_my_role()) = 'admin')
  WITH CHECK ((SELECT public.get_my_role()) = 'admin');


-- ───────────────────────────────────────────────────────────────
-- PART 5: Internal functions are not callable by visitors
-- SECURITY DEFINER functions get EXECUTE for PUBLIC by default.
-- BEFORE RUNNING: confirm the `search` and `increment-fatwa-view` Edge
-- Functions create their Supabase client with SUPABASE_SERVICE_ROLE_KEY
-- (their source is not in the repo). If either uses the anon key, these
-- revokes break search caching, analytics or view counts.
-- ───────────────────────────────────────────────────────────────
-- Revokes every overload by name, so it works whatever the production
-- argument types are (they differ from the migration file).
DO $$
DECLARE fn regprocedure;
BEGIN
  FOR fn IN
    SELECT oid::regprocedure FROM pg_proc
     WHERE pronamespace = 'public'::regnamespace
       AND proname IN ('search_cache_set', 'search_cache_get', 'search_cache_cleanup',
                       'log_search_query', 'log_search_click', 'increment_fatwa_view')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
  END LOOP;
END $$;

-- Direct inserts into the analytics tables (bypassing the Edge Function).
DROP POLICY IF EXISTS "search_queries_insert" ON public.search_queries;
DROP POLICY IF EXISTS "search_clicks_insert" ON public.search_clicks;


-- ───────────────────────────────────────────────────────────────
-- PART 6: Searchers' names (optional, needs a decision)
-- The site no longer sends a searcher's name (useEnterpriseSearch.js).
-- Names already logged can be cleared with the statement below.
-- It changes data, so run it only after Hidayat approves.
-- ───────────────────────────────────────────────────────────────
-- UPDATE public.search_queries SET username = 'Guest' WHERE username IS DISTINCT FROM 'Guest';

-- E4 proposed grants. Do not run until the owner approves.
-- This file does not change Supabase by itself. Nothing in the app executes it.
--
-- What a read-only check found (6 Dec 2026), using only the anon key already
-- shipped in the client (role anon, project unsmtschmcvftfqwabaq):
--
--   mzo_insight.portal_users          SELECT yes, 145 rows. Columns include pin,
--                                     username, role, and the *_autho flags.
--                                     INSERT, UPDATE, and DELETE are also allowed.
--                                     pin values are not scrypt hashes (121 set,
--                                     24 blank, 0 hashed).
--   mzo_insight.activity_logs         SELECT yes, 4328 rows. UPDATE and DELETE allowed.
--   mzo_insight.stock_allotments      SELECT yes, 180 rows. DELETE allowed.
--   mzo_insight.stock_snapshot        SELECT yes, 952 rows.
--   mzo_insight.stock_upload_meta     SELECT yes, 16 rows.
--   mzo_insight.stock_allot_seq       SELECT yes.
--   mzo_insight.important_unbilled_months  SELECT yes, 8 rows. Includes sheet_id.
--   public.mzo_power_substations      SELECT yes, 98 rows. DELETE allowed.
--   public.mzo_power_corrections      SELECT yes, 2 rows. DELETE allowed.
--
-- The new project gmasnqebdogtavoudbke rejected that same anon key on the REST
-- API (401). Its anon key is not in the client, so portal_users there was not
-- readable in this check. Its Storage objects are public with no key:
--   stock/snapshot.csv
--   reports/pending_mc/snapshot.csv
--   reports/disconnection/snapshot.csv
--   reports/load_extension/snapshot.csv
-- scripts/create_insight_project_gmasnqeb.sql already revokes anon on
-- mzo_insight. Run section A on the new project only if those grants were
-- applied from an older script (create_mzo_insight_portal_users.sql and the
-- other GRANT ALL scripts).
--
-- WARNING before section A on the OLD project: server.js falls back to this
-- anon key when SUPABASE_KEY is unset. Production is expected to set
-- SUPABASE_KEY. If that value is still the anon key, login, activity logs,
-- and Power Map writes will fail after the revoke until the server uses the
-- service_role key. Do not paste the service_role key into git or HTML.
-- Confirm the Vercel SUPABASE_KEY / INSIGHT_SUPABASE_KEY role is service_role
-- before running section A. This task did not change env vars or rotate keys.
--
-- A one-row insert probe (username __e4_probe_old__) was created because
-- Prefer: tx=rollback did not roll back, then deleted. The portal_users count
-- was 145 before and after. No other rows were written.

-- ---------------------------------------------------------------------------
-- A. Old project unsmtschmcvftfqwabaq (and new project if anon still has grants)
--    Run in the SQL editor. service_role keeps full access for server.js.
-- ---------------------------------------------------------------------------

REVOKE ALL ON ALL TABLES IN SCHEMA mzo_insight FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA mzo_insight FROM anon, authenticated;
REVOKE ALL ON ALL ROUTINES IN SCHEMA mzo_insight FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA mzo_insight
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA mzo_insight
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA mzo_insight TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA mzo_insight TO service_role;

ALTER TABLE mzo_insight.portal_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE mzo_insight.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE mzo_insight.important_unbilled_months ENABLE ROW LEVEL SECURITY;
ALTER TABLE mzo_insight.stock_upload_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE mzo_insight.stock_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE mzo_insight.stock_allot_seq ENABLE ROW LEVEL SECURITY;
ALTER TABLE mzo_insight.stock_allotments ENABLE ROW LEVEL SECURITY;

-- No anon/authenticated policies. service_role bypasses RLS.
DROP POLICY IF EXISTS portal_users_anon_all ON mzo_insight.portal_users;
DROP POLICY IF EXISTS activity_logs_anon_all ON mzo_insight.activity_logs;

-- ---------------------------------------------------------------------------
-- B. Power Map on the old project (public.mzo_power_substations / corrections).
--    The map page reads with the anon key. Writes should be the server, with
--    the service_role key. Run B only after SUPABASE_KEY is service_role.
--    Until then, leave the existing FOR ALL policies in place or the map's
--    save path that still uses the anon key will 401.
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS mzo_power_substations_anon_all ON public.mzo_power_substations;
DROP POLICY IF EXISTS mzo_power_corrections_anon_all ON public.mzo_power_corrections;

CREATE POLICY mzo_power_substations_anon_read
  ON public.mzo_power_substations
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY mzo_power_corrections_anon_read
  ON public.mzo_power_corrections
  FOR SELECT
  TO anon, authenticated
  USING (true);

REVOKE INSERT, UPDATE, DELETE ON public.mzo_power_substations FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.mzo_power_corrections FROM anon, authenticated;
GRANT SELECT ON public.mzo_power_substations TO anon, authenticated;
GRANT SELECT ON public.mzo_power_corrections TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- C. Do NOT run this yet. New project storage is world-readable. Making the
--    buckets private will break the browser GET of snapshot.csv until the app
--    returns short-lived signed read URLs. Stock upload already uses a signed
--    upload URL. Add signed reads first, then run this.
-- ---------------------------------------------------------------------------
--
-- UPDATE storage.buckets SET public = false WHERE id IN ('stock', 'reports');
--
-- DROP POLICY IF EXISTS stock_public_read ON storage.objects;
-- CREATE POLICY stock_public_read
--   ON storage.objects FOR SELECT
--   TO authenticated
--   USING (bucket_id = 'stock');
--
-- Same idea for bucket "reports" (pending_mc, disconnection, load_extension).

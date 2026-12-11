-- TRUNCATE is not subject to row-level security. API client roles only
-- need row-level operations; leave their existing DML and policies intact.
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- Supabase migrations run as postgres. Remove the corresponding default
-- privilege so newly created public tables do not reintroduce it.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE TRUNCATE ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE ON TABLES FROM PUBLIC, anon, authenticated;

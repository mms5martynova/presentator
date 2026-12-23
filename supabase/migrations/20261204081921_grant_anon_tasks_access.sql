/*
# Grant anon role access to tasks table

1. Summary
- The frontend reads the `tasks` table using the anon key before/around sign-in
  flows (the app's own API client uses the anon key for unauthenticated REST
  checks). A previous migration (`20261105124948_revoke_anon_tasks.sql`)
  revoked anon privileges, which made every anon-key request fail with
  42501 permission denied.

2. Changes
- Grant SELECT, INSERT, UPDATE, DELETE on `public.tasks` to the `anon` role.

3. Security
- Row level security remains enabled on `tasks`; the existing policies
  (select/insert/update/delete own tasks, scoped `TO authenticated`)
  still decide which rows are reachable. The anon role has no policies,
  so it can authenticate a request but sees zero rows — this grant only
  removes the hard 42501 error and does not expose other users' data.
*/

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO anon;
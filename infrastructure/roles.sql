-- Apply once to a new database after Drizzle. Provision LOGIN identities separately.
BEGIN;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE ROLE evolve_web;
CREATE ROLE evolve_import;
CREATE ROLE evolve_index;
CREATE ROLE evolve_monitor;
GRANT SELECT ON stations, source_ids, station_snapshots, import_runs, vehicles
  TO evolve_web, evolve_import;
GRANT SELECT ON public_records, public_repos, hidden_records TO evolve_web;
GRANT SELECT, INSERT, UPDATE, DELETE ON login_states, sessions, private_reports, checkins TO evolve_web;
GRANT SELECT, INSERT ON accounts TO evolve_web;
GRANT INSERT ON stations, source_ids, station_snapshots, import_runs, identity_conflicts TO evolve_import;
GRANT UPDATE ON import_runs TO evolve_import;
GRANT INSERT, UPDATE ON vehicles TO evolve_import;
GRANT SELECT, INSERT, UPDATE ON stream_progress, public_repos, public_records TO evolve_index;
GRANT DELETE ON public_records TO evolve_index;
GRANT SELECT (source, imported_at, data_date) ON import_runs TO evolve_monitor;
GRANT SELECT (last_synced_at) ON vehicles TO evolve_monitor;
GRANT SELECT ON stream_progress TO evolve_monitor;
COMMIT;

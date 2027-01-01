-- Apply as schema owner after creating a dedicated jobpilot_runtime login.
-- This role must not own the schema or have superuser or BYPASSRLS privileges.
GRANT USAGE ON SCHEMA public TO jobpilot_runtime;
GRANT SELECT, INSERT ON users TO jobpilot_runtime;
GRANT SELECT, DELETE ON registration_invites TO jobpilot_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_attempts, settings, reusable_answers, jobs,
  runs, applications, cvs, review_queue, cv_documents TO jobpilot_runtime;
GRANT SELECT, INSERT ON audit_log TO jobpilot_runtime;
GRANT USAGE ON SEQUENCE settings_id_seq, reusable_answers_id_seq, jobs_id_seq, applications_id_seq,
  cvs_id_seq, review_queue_id_seq, audit_log_id_seq, cv_documents_id_seq TO jobpilot_runtime;
GRANT EXECUTE ON FUNCTION current_user_id() TO jobpilot_runtime;
GRANT SELECT, INSERT ON cv_files TO jobpilot_runtime;

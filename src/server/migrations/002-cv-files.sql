-- Private PDF contents shared by CV versions and their application history.
CREATE TABLE IF NOT EXISTS cv_files (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_path text NOT NULL,
  pdf bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, file_path),
  CHECK (file_path = '/app/data/cvs/' || user_id::text || '/' || split_part(file_path, '/', 6)
    AND split_part(file_path, '/', 6) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'),
  CHECK (octet_length(pdf) BETWEEN 5 AND 5242880 AND substring(pdf FROM 1 FOR 5) = decode('255044462d', 'hex'))
);
ALTER TABLE cv_files ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='cv_files'::regclass AND polname='cv_files_user_isolation') THEN
    CREATE POLICY cv_files_user_isolation ON cv_files
      USING (user_id = current_user_id()) WITH CHECK (user_id = current_user_id());
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='jobpilot_runtime') THEN
    GRANT SELECT, INSERT ON cv_files TO jobpilot_runtime;
  END IF;
END $$;

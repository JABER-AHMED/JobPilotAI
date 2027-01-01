-- No backfill from discovery time. Only the source can supply a publication date.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;

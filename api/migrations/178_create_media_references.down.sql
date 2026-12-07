ALTER TABLE files DROP COLUMN IF EXISTS ref_verified_at;
ALTER TABLE files DROP COLUMN IF EXISTS last_dereferenced_reason;
ALTER TABLE files DROP COLUMN IF EXISTS last_dereferenced_at;

DROP TABLE IF EXISTS media_unresolved_references;
DROP TABLE IF EXISTS media_reference_audits;
DROP TABLE IF EXISTS media_references;

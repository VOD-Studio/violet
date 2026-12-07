-- 178_create_media_references: 建立权威素材引用登记表、全站核对记录与无法归一路径记录

CREATE TABLE IF NOT EXISTS media_references (
	id          UUID PRIMARY KEY,
	file_id     UUID NOT NULL REFERENCES files(id) ON DELETE CASCADE,
	owner_type  VARCHAR(40) NOT NULL,
	owner_id    VARCHAR(128) NOT NULL,
	field       VARCHAR(64) NOT NULL,
	protection  VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (protection IN ('active', 'draft', 'published', 'history')),
	owner_title VARCHAR(255) NOT NULL DEFAULT '',
	owner_href  VARCHAR(255) NOT NULL DEFAULT '',
	created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
	updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
	UNIQUE (file_id, owner_type, owner_id, field)
);

CREATE INDEX IF NOT EXISTS idx_media_references_file_id ON media_references (file_id);
CREATE INDEX IF NOT EXISTS idx_media_references_owner ON media_references (owner_type, owner_id);

CREATE TABLE IF NOT EXISTS media_reference_audits (
	id               UUID PRIMARY KEY,
	status           VARCHAR(20) NOT NULL CHECK (status IN ('running', 'completed', 'partial', 'failed')),
	started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
	completed_at     TIMESTAMPTZ,
	checked_sources  JSONB NOT NULL DEFAULT '[]'::jsonb,
	failed_sources   JSONB NOT NULL DEFAULT '[]'::jsonb,
	scanned_files    INTEGER NOT NULL DEFAULT 0,
	total_references INTEGER NOT NULL DEFAULT 0,
	unresolved_count INTEGER NOT NULL DEFAULT 0,
	error_message    TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_media_reference_audits_started_at ON media_reference_audits (started_at DESC);

CREATE TABLE IF NOT EXISTS media_unresolved_references (
	id                UUID PRIMARY KEY,
	audit_id          UUID NOT NULL REFERENCES media_reference_audits(id) ON DELETE CASCADE,
	owner_type        VARCHAR(40) NOT NULL,
	owner_id          VARCHAR(128) NOT NULL,
	field             VARCHAR(64) NOT NULL,
	owner_title       VARCHAR(255) NOT NULL DEFAULT '',
	owner_href        VARCHAR(255) NOT NULL DEFAULT '',
	raw_url           TEXT NOT NULL,
	candidate_file_id UUID REFERENCES files(id) ON DELETE SET NULL,
	reason            VARCHAR(255) NOT NULL DEFAULT '',
	created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_media_unresolved_references_audit ON media_unresolved_references (audit_id);
CREATE INDEX IF NOT EXISTS idx_media_unresolved_references_candidate ON media_unresolved_references (candidate_file_id) WHERE candidate_file_id IS NOT NULL;

ALTER TABLE files ADD COLUMN IF NOT EXISTS last_dereferenced_at TIMESTAMPTZ;
ALTER TABLE files ADD COLUMN IF NOT EXISTS last_dereferenced_reason VARCHAR(120) NOT NULL DEFAULT '';
ALTER TABLE files ADD COLUMN IF NOT EXISTS ref_verified_at TIMESTAMPTZ;

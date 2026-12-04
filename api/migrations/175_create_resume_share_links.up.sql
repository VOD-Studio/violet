-- 多用户简历模块 T3：私密短链分享、独立脱敏策略、访问码哈希与访问统计
CREATE TABLE IF NOT EXISTS resume_share_links (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    resume_id        UUID NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
    owner_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token            VARCHAR(64) NOT NULL,
    label            VARCHAR(120) NOT NULL DEFAULT '',
    passcode_hash    VARCHAR(255) NOT NULL DEFAULT '',
    privacy_mask     JSONB NOT NULL DEFAULT '{}'::jsonb,
    allow_pdf        BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at       TIMESTAMPTZ,
    revoked_at       TIMESTAMPTZ,
    view_count       BIGINT NOT NULL DEFAULT 0,
    download_count   BIGINT NOT NULL DEFAULT 0,
    last_accessed_at TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_resume_share_links_token
    ON resume_share_links (token);

CREATE INDEX IF NOT EXISTS idx_resume_share_links_resume_id
    ON resume_share_links (resume_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_resume_share_links_owner_id
    ON resume_share_links (owner_id);

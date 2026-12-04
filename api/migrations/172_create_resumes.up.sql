-- 简历聚合主表：支持多用户维护多份简历、工作稿与发布版分离、每人至多一份公开主简历。
CREATE TABLE resumes (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(120) NOT NULL DEFAULT '',
    locale VARCHAR(35) NOT NULL DEFAULT 'zh-CN',
    template_id VARCHAR(40) NOT NULL DEFAULT 'classic-mono',
    theme_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    schema_version INTEGER NOT NULL DEFAULT 1,
    draft_doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    published_doc JSONB,
    published_hash VARCHAR(64) NOT NULL DEFAULT '',
    is_primary_public BOOLEAN NOT NULL DEFAULT FALSE,
    public_privacy_mask JSONB NOT NULL DEFAULT '{"hide_phone":true}'::jsonb,
    public_allow_pdf BOOLEAN NOT NULL DEFAULT TRUE,
    version BIGINT NOT NULL DEFAULT 1,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_resumes_primary_must_be_published
        CHECK (NOT is_primary_public OR published_doc IS NOT NULL),
    CONSTRAINT chk_resumes_version_positive CHECK (version >= 1)
);

CREATE INDEX idx_resumes_owner_updated
    ON resumes (owner_id, updated_at DESC)
    WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX idx_resumes_owner_primary_public
    ON resumes (owner_id)
    WHERE is_primary_public = TRUE AND deleted_at IS NULL;

-- 历史发布快照表：每次发布生成一条不可变快照，供回滚与历史查看。
CREATE TABLE resume_revisions (
    id UUID PRIMARY KEY,
    resume_id UUID NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
    revision_no INTEGER NOT NULL CHECK (revision_no >= 1),
    note VARCHAR(200) NOT NULL DEFAULT '',
    template_id VARCHAR(40) NOT NULL DEFAULT 'classic-mono',
    theme_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    doc_snapshot JSONB NOT NULL,
    content_hash VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (resume_id, revision_no)
);

CREATE INDEX idx_resume_revisions_resume_created
    ON resume_revisions (resume_id, revision_no DESC);

-- 简历权限点：
-- - resume:self：默认授予全部内置用户角色（含普通注册用户 user），允许管理员按角色下掉；
-- - resume:view / resume:manage：后台治理权限，默认授予 admin。
INSERT INTO permissions (code, name, type, parent_id, sort, is_builtin)
VALUES ('resume', '简历', 'menu', NULL, 21, TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO permissions (code, name, description, type, is_builtin) VALUES
    ('resume:self', '管理个人简历', '创建、编辑、发布、删除本人简历及配置公开与导入导出', 'action', TRUE),
    ('resume:view', '查看简历治理', '查看站点简历配置与公开主简历列表', 'action', TRUE),
    ('resume:manage', '管理简历治理', '配置站点默认简历入口、配额与下架违规公开简历', 'action', TRUE)
ON CONFLICT (code) DO NOTHING;

UPDATE permissions p
SET parent_id = m.id
FROM permissions m
WHERE m.code = 'resume' AND m.type = 'menu'
  AND p.code IN ('resume:self', 'resume:view', 'resume:manage');

-- resume:self 默认授予所有内置角色（user/author/editor/admin/superadmin），管理员可随时收回。
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r, permissions p
WHERE r.name IN ('user', 'author', 'editor', 'admin', 'superadmin')
  AND p.code = 'resume:self'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r, permissions p
WHERE r.name = 'admin' AND p.code IN ('resume:view', 'resume:manage')
ON CONFLICT DO NOTHING;

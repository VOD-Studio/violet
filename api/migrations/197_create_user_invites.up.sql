-- 197: 注册邀请链接（issue #855）
-- 链接令牌只存摘要；used_count 由注册事务条件自增，max_uses 为空表示不限次数。
CREATE TABLE user_invites (
    id          UUID PRIMARY KEY,
    token_hash  TEXT NOT NULL UNIQUE,
    role        VARCHAR(32) NOT NULL DEFAULT 'user',
    max_uses    INTEGER NULL CHECK (max_uses IS NULL OR max_uses > 0),
    used_count  INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ NULL,
    note        TEXT NOT NULL DEFAULT '',
    created_by  UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_user_invites_created ON user_invites (created_at DESC, id DESC);

CREATE TABLE user_invite_redemptions (
    invite_id   UUID NOT NULL REFERENCES user_invites(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (invite_id, user_id)
);

-- 邮箱注册在验证邮箱后才算用掉一次邀请；待验证期间记下所持邀请。
ALTER TABLE users ADD COLUMN pending_invite_id UUID NULL REFERENCES user_invites(id) ON DELETE SET NULL;

INSERT INTO permissions (code, name, description, type, is_builtin) VALUES
    ('user:invite', '管理邀请链接', '生成、查看与撤销注册邀请链接', 'action', TRUE)
ON CONFLICT (code) DO NOTHING;

UPDATE permissions p SET parent_id = m.id FROM permissions m
WHERE m.type = 'menu' AND m.code = 'user' AND p.code = 'user:invite';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'admin' AND p.code = 'user:invite'
ON CONFLICT DO NOTHING;

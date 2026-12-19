-- 196: 推文置顶与隐藏（issue #852）
-- hidden_at 非空 = 已隐藏：对他人不可见，作者本人仍可见，可恢复；删除仍为物理删除。
-- pinned_at 非空 = 置顶：全站同时最多一条，由部分唯一索引兜底。

ALTER TABLE tweets
    ADD COLUMN hidden_at TIMESTAMPTZ NULL,
    ADD COLUMN pinned_at TIMESTAMPTZ NULL;

CREATE UNIQUE INDEX idx_tweets_single_pin ON tweets ((TRUE)) WHERE pinned_at IS NOT NULL;
CREATE INDEX idx_tweets_hidden ON tweets (hidden_at DESC, id DESC) WHERE hidden_at IS NOT NULL;

INSERT INTO permissions (code, name, description, type, is_builtin) VALUES
    ('tweet:view', '查看推文管理', '后台推文管理页可见', 'action', TRUE),
    ('tweet:pin', '置顶推文', '置顶或取消置顶推文；全站同时只有一条', 'action', TRUE),
    ('tweet:hide', '隐藏推文', '隐藏或恢复推文；隐藏后只有作者本人可见', 'action', TRUE)
ON CONFLICT (code) DO NOTHING;

UPDATE permissions p SET parent_id = m.id FROM permissions m
WHERE m.type = 'menu' AND m.code = 'tweet' AND p.code IN ('tweet:view', 'tweet:pin', 'tweet:hide');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'admin' AND p.code IN ('tweet:view', 'tweet:pin', 'tweet:hide')
ON CONFLICT DO NOTHING;

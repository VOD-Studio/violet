-- 198: 聊天公开频道。频道是第三种会话形态，登录用户无需邀请即可加入；
-- 简介与归档只对频道有意义，direct / room 保持默认值。
ALTER TABLE chat_conversations DROP CONSTRAINT chat_conversations_kind_check;
ALTER TABLE chat_conversations
    ADD CONSTRAINT chat_conversations_kind_check CHECK (kind IN ('direct', 'room', 'channel'));

ALTER TABLE chat_conversations
    ADD COLUMN description VARCHAR(200) NOT NULL DEFAULT '',
    ADD COLUMN archived_at TIMESTAMPTZ;

CREATE INDEX idx_chat_conversations_channels
    ON chat_conversations (created_at, id)
    WHERE kind = 'channel';

-- 频道的创建、改名、简介、在场 Bot 与归档由站长在后台维护。
INSERT INTO permissions (code, name, description, type, is_builtin) VALUES
    ('chat:channel-manage', '管理聊天频道', '创建、归档公开频道，设置简介与在场的 Bot', 'action', TRUE)
ON CONFLICT (code) DO NOTHING;

UPDATE permissions p
SET parent_id = m.id
FROM permissions m
WHERE m.type = 'menu' AND m.code = 'admin'
  AND p.code = 'chat:channel-manage';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r, permissions p
WHERE r.name = 'admin' AND p.code = 'chat:channel-manage'
ON CONFLICT DO NOTHING;

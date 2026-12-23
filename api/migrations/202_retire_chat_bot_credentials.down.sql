-- 新建账号没有凭据，补一个无人持有明文的哈希以恢复非空约束；需要接入时重置 token。
UPDATE chat_bots
SET token_hash = md5(gen_random_uuid()::text) || md5(gen_random_uuid()::text)
WHERE token_hash IS NULL;
ALTER TABLE chat_bots ALTER COLUMN token_hash SET NOT NULL;

INSERT INTO permissions (code, name, description, type, is_builtin) VALUES
    ('chat:bot-manage', '管理聊天 Bot', '注册、改名、启停、重置 token 与吊销站内聊天 bot', 'action', TRUE)
ON CONFLICT (code) DO NOTHING;

UPDATE permissions p
SET parent_id = m.id
FROM permissions m
WHERE m.type = 'menu' AND m.code = 'admin'
  AND p.code = 'chat:bot-manage';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r, permissions p
WHERE r.name = 'admin' AND p.code = 'chat:bot-manage'
ON CONFLICT DO NOTHING;

INSERT INTO permissions (code, name, description, type, is_builtin) VALUES
    ('chat:federation-view', '查看聊天联邦', '查看 Kizuna 对端白名单', 'action', TRUE),
    ('chat:federation-manage', '管理聊天联邦', '添加、更新及移除 Kizuna 白名单对端', 'action', TRUE)
ON CONFLICT (code) DO NOTHING;

UPDATE permissions p SET parent_id = m.id FROM permissions m
WHERE m.type = 'menu' AND m.code = 'admin' AND p.code IN ('chat:federation-view', 'chat:federation-manage');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'admin' AND p.code IN ('chat:federation-view', 'chat:federation-manage')
ON CONFLICT DO NOTHING;

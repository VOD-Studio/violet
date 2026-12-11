DELETE FROM role_permissions WHERE permission_id IN (
    SELECT id FROM permissions WHERE code IN ('chat:federation-view', 'chat:federation-manage')
);
DELETE FROM permissions WHERE code IN ('chat:federation-view', 'chat:federation-manage');

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('moderation:view', 'moderation:manage'));
DELETE FROM permissions WHERE code IN ('moderation:view', 'moderation:manage');
DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code = 'moderation' AND type = 'menu' AND NOT EXISTS (SELECT 1 FROM permissions child WHERE child.parent_id = permissions.id));
DELETE FROM permissions p WHERE code = 'moderation' AND type = 'menu' AND NOT EXISTS (SELECT 1 FROM permissions child WHERE child.parent_id = p.id);

ALTER TABLE comments DROP COLUMN IF EXISTS moderation_hits;
DROP TABLE IF EXISTS moderation_blacklist;
DROP TABLE IF EXISTS moderation_terms;
DROP TABLE IF EXISTS moderation_scene_policies;

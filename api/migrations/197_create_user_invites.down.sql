DELETE FROM role_permissions WHERE permission_id = (SELECT id FROM permissions WHERE code = 'user:invite');
DELETE FROM permissions WHERE code = 'user:invite';
DELETE FROM site_settings WHERE key = 'registration_invite_only';
ALTER TABLE users DROP COLUMN IF EXISTS pending_invite_id;
DROP TABLE IF EXISTS user_invite_redemptions;
DROP TABLE IF EXISTS user_invites;

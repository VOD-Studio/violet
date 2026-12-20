DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('tweet:view', 'tweet:pin', 'tweet:hide'));
DELETE FROM permissions WHERE code IN ('tweet:view', 'tweet:pin', 'tweet:hide');

DROP INDEX IF EXISTS idx_tweets_hidden;
DROP INDEX IF EXISTS idx_tweets_single_pin;
ALTER TABLE tweets DROP COLUMN IF EXISTS pinned_at, DROP COLUMN IF EXISTS hidden_at;

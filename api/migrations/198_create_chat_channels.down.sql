DELETE FROM role_permissions
WHERE permission_id = (SELECT id FROM permissions WHERE code = 'chat:channel-manage');
DELETE FROM permissions WHERE code = 'chat:channel-manage';
DROP INDEX IF EXISTS idx_chat_conversations_channels;
DELETE FROM chat_conversations WHERE kind = 'channel';
ALTER TABLE chat_conversations
    DROP COLUMN IF EXISTS archived_at,
    DROP COLUMN IF EXISTS description;
ALTER TABLE chat_conversations DROP CONSTRAINT chat_conversations_kind_check;
ALTER TABLE chat_conversations
    ADD CONSTRAINT chat_conversations_kind_check CHECK (kind IN ('direct', 'room'));

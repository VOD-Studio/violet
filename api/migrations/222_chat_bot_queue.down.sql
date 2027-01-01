ALTER TABLE chat_conversation_members DROP COLUMN IF EXISTS invited_by;
DROP INDEX IF EXISTS idx_chat_messages_bot_active;
DROP TABLE IF EXISTS chat_bot_queue;

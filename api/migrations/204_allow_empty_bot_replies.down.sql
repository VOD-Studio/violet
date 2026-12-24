DROP TRIGGER chat_federation_message_outbox ON chat_messages;
CREATE TRIGGER chat_federation_message_outbox AFTER UPDATE OF content, edited_at, deleted_at, bot_status ON chat_messages
    FOR EACH ROW EXECUTE FUNCTION chat_federation_local_message();

UPDATE chat_messages SET bot_status = 'failed'
WHERE message_type = 'text' AND bot_status = 'completed' AND btrim(content) = '';

ALTER TABLE chat_messages DROP CONSTRAINT chk_chat_message_payload;

ALTER TABLE chat_messages
    ADD CONSTRAINT chk_chat_message_payload CHECK (
        (message_type = 'text' AND (length(btrim(content)) > 0 OR bot_status IN ('pending', 'thinking', 'failed')))
        OR message_type IN ('image', 'video', 'voice', 'file')
        OR (message_type = 'system' AND length(btrim(content)) > 0)
        OR (message_type = 'tweet_share' AND shared_tweet_id IS NOT NULL)
        OR (message_type = 'music_share' AND music_share IS NOT NULL)
    );

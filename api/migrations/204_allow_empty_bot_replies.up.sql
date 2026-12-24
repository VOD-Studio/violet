-- 生成的回复可以没有正文，例如只画了一张图，只留下过程。这样的回复不同步到其他站点。

ALTER TABLE chat_messages DROP CONSTRAINT chk_chat_message_payload;

ALTER TABLE chat_messages
    ADD CONSTRAINT chk_chat_message_payload CHECK (
        (message_type = 'text' AND (length(btrim(content)) > 0 OR bot_status IN ('pending', 'thinking', 'failed')
            OR (bot_status = 'completed' AND jsonb_array_length(bot_tool_calls) > 0)))
        OR message_type IN ('image', 'video', 'voice', 'file')
        OR (message_type = 'system' AND length(btrim(content)) > 0)
        OR (message_type = 'tweet_share' AND shared_tweet_id IS NOT NULL)
        OR (message_type = 'music_share' AND music_share IS NOT NULL)
    );

DROP TRIGGER chat_federation_message_outbox ON chat_messages;
CREATE TRIGGER chat_federation_message_outbox AFTER UPDATE OF content, edited_at, deleted_at, bot_status ON chat_messages
    FOR EACH ROW
    WHEN (NEW.deleted_at IS NOT NULL OR NEW.bot_status IS DISTINCT FROM 'completed' OR NEW.content <> '')
    EXECUTE FUNCTION chat_federation_local_message();

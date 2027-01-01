-- 灵伴正在回答别的问题时，排在后面等它回应的消息。整份清单由 MofuBot 给出，updated_at 太旧的不再算数。
CREATE TABLE chat_bot_queue (
    message_id      UUID PRIMARY KEY REFERENCES chat_messages(id) ON DELETE CASCADE,
    conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    updated_at      TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_chat_bot_queue_conversation ON chat_bot_queue (conversation_id);

-- 会话列表要知道哪些会话里还有灵伴在写。
CREATE INDEX idx_chat_messages_bot_active ON chat_messages (conversation_id)
    WHERE bot_status IN ('pending', 'thinking', 'streaming') AND deleted_at IS NULL;

ALTER TABLE chat_conversation_members
    ADD COLUMN invited_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- 加入时紧跟着一条以邀请人名义发出的系统消息，据此补上以前的；认不准的留空。
UPDATE chat_conversation_members member
SET invited_by = joined.sender_id
FROM (
    SELECT m.conversation_id, m.user_id, min(msg.sender_id::text)::uuid AS sender_id
    FROM chat_conversation_members m
    JOIN chat_messages msg ON msg.conversation_id = m.conversation_id
        AND msg.message_type = 'system'
        AND msg.content LIKE '%已加入群聊'
        AND msg.created_at BETWEEN m.joined_at AND m.joined_at + INTERVAL '2 seconds'
    WHERE m.left_at IS NULL
    GROUP BY m.conversation_id, m.user_id
    HAVING count(*) = 1
) joined
WHERE member.conversation_id = joined.conversation_id
  AND member.user_id = joined.user_id
  AND joined.sender_id <> member.user_id;

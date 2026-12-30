-- 收藏：每人至多一个只有自己的会话。
ALTER TABLE chat_conversations DROP CONSTRAINT chat_conversations_kind_check;
ALTER TABLE chat_conversations
    ADD CONSTRAINT chat_conversations_kind_check CHECK (kind IN ('direct', 'room', 'channel', 'saved'));
CREATE UNIQUE INDEX idx_chat_conversations_saved_owner ON chat_conversations(owner_id) WHERE kind = 'saved';

-- 置顶会话只影响自己的列表。
ALTER TABLE chat_conversation_members ADD COLUMN pinned_at TIMESTAMPTZ;

-- 转发保留最初的作者；作者账号清理后只剩内容。
ALTER TABLE chat_messages ADD COLUMN forwarded_from UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE chat_message_pins (
    message_id      UUID PRIMARY KEY REFERENCES chat_messages(id) ON DELETE CASCADE,
    conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    pinned_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    pinned_at       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_chat_message_pins_conversation ON chat_message_pins(conversation_id);

ALTER TABLE chat_events
    DROP CONSTRAINT IF EXISTS chat_events_event_type_check;

ALTER TABLE chat_events
    ADD CONSTRAINT chat_events_event_type_check
        CHECK (event_type IN (
            'message.created',
            'pins.updated',
            'room.invited',
            'conversation.created',
            'member.changed',
            'message.deleted',
            'message.reaction.updated',
            'message.updated',
            'read.advanced'
        ));

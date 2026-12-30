DELETE FROM chat_events WHERE event_type = 'pins.updated';
ALTER TABLE chat_events
    DROP CONSTRAINT IF EXISTS chat_events_event_type_check;

ALTER TABLE chat_events
    ADD CONSTRAINT chat_events_event_type_check
        CHECK (event_type IN (
            'message.created',
            'room.invited',
            'conversation.created',
            'member.changed',
            'message.deleted',
            'message.reaction.updated',
            'message.updated',
            'read.advanced'
        ));

DROP TABLE chat_message_pins;
ALTER TABLE chat_messages DROP COLUMN forwarded_from;
ALTER TABLE chat_conversation_members DROP COLUMN pinned_at;
DROP INDEX idx_chat_conversations_saved_owner;
DELETE FROM chat_conversations WHERE kind = 'saved';
ALTER TABLE chat_conversations DROP CONSTRAINT chat_conversations_kind_check;
ALTER TABLE chat_conversations
    ADD CONSTRAINT chat_conversations_kind_check CHECK (kind IN ('direct', 'room', 'channel'));

DELETE FROM chat_events WHERE event_type IN ('management.updated', 'messages.cleared');
ALTER TABLE chat_events DROP CONSTRAINT IF EXISTS chat_events_event_type_check;
ALTER TABLE chat_events
    ADD CONSTRAINT chat_events_event_type_check
        CHECK (event_type IN (
            'message.created', 'pins.updated', 'room.invited', 'conversation.created', 'member.changed',
            'message.deleted', 'message.reaction.updated', 'message.updated', 'read.advanced'
        ));

DROP TABLE chat_room_logs;
DROP TABLE chat_message_reports;
DROP TABLE chat_join_requests;
DROP TABLE chat_room_bans;
ALTER TABLE chat_messages DROP COLUMN cleared;
ALTER TABLE chat_conversation_members DROP COLUMN removed_by, DROP COLUMN removed;
ALTER TABLE chat_conversations DROP COLUMN join_approval, DROP COLUMN slow_mode_seconds, DROP COLUMN only_admins_speak;

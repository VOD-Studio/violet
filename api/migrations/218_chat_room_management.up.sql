-- 房间的发言与加入规则；慢速模式的单位是秒，0 为关闭。
ALTER TABLE chat_conversations
    ADD COLUMN only_admins_speak BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN slow_mode_seconds INTEGER NOT NULL DEFAULT 0 CHECK (slow_mode_seconds IN (0, 10, 60, 300)),
    ADD COLUMN join_approval BOOLEAN NOT NULL DEFAULT false;

-- removed 表示被移出、但房间还留在他的列表里只供翻旧消息；自己离开或从列表拿掉后为 false。
ALTER TABLE chat_conversation_members
    ADD COLUMN removed BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN removed_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- 移出成员时一并清掉的消息，不在历史里留下占位。
ALTER TABLE chat_messages ADD COLUMN cleared BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE chat_room_bans (
    conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    banned_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE chat_join_requests (
    conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invited_by      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE chat_message_reports (
    message_id      UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
    reporter_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    reason          VARCHAR(200) NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at     TIMESTAMPTZ,
    PRIMARY KEY (message_id, reporter_id)
);
CREATE INDEX idx_chat_message_reports_open ON chat_message_reports(conversation_id, created_at) WHERE resolved_at IS NULL;

CREATE TABLE chat_room_logs (
    id              BIGSERIAL PRIMARY KEY,
    conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    actor_id        UUID REFERENCES users(id) ON DELETE SET NULL,
    action          VARCHAR(32) NOT NULL,
    target_id       UUID REFERENCES users(id) ON DELETE SET NULL,
    detail          VARCHAR(200) NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_chat_room_logs_conversation ON chat_room_logs(conversation_id, id DESC);

ALTER TABLE chat_events DROP CONSTRAINT IF EXISTS chat_events_event_type_check;
ALTER TABLE chat_events
    ADD CONSTRAINT chat_events_event_type_check
        CHECK (event_type IN (
            'message.created', 'pins.updated', 'room.invited', 'conversation.created', 'member.changed',
            'message.deleted', 'message.reaction.updated', 'message.updated', 'read.advanced',
            'management.updated', 'messages.cleared'
        ));

CREATE TABLE chat_federation_notification_calls (
    call_id TEXT PRIMARY KEY,
    bot_federation_id TEXT NOT NULL,
    room_id UUID NOT NULL,
    actor_id UUID NOT NULL,
    muted BOOLEAN NOT NULL
);

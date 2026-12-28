CREATE TABLE chat_bot_pauses (
    bot_user_id UUID NOT NULL REFERENCES chat_bots(user_id) ON DELETE CASCADE,
    peer TEXT NOT NULL,
    room_id UUID REFERENCES chat_conversations(id) ON DELETE CASCADE,
    function TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_chat_bot_pauses_site ON chat_bot_pauses (bot_user_id, peer, function) WHERE room_id IS NULL;
CREATE UNIQUE INDEX idx_chat_bot_pauses_room ON chat_bot_pauses (bot_user_id, peer, room_id, function) WHERE room_id IS NOT NULL;
CREATE INDEX idx_chat_bot_pauses_room_id ON chat_bot_pauses (room_id) WHERE room_id IS NOT NULL;

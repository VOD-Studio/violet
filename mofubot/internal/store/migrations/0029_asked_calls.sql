-- 在聊天室里提出、要等本人确认的调用。room_id 为空表示不是这样提出的。
ALTER TABLE call_log ADD COLUMN room_id TEXT NOT NULL DEFAULT '';
ALTER TABLE call_log ADD COLUMN message_id TEXT NOT NULL DEFAULT '';
ALTER TABLE call_log ADD COLUMN person TEXT NOT NULL DEFAULT '';
ALTER TABLE call_log ADD COLUMN title TEXT NOT NULL DEFAULT '';
ALTER TABLE call_log ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX call_log_room ON call_log (site_id, room_id, created_at) WHERE room_id <> '';

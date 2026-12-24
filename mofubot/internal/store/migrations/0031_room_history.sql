-- 每个聊天室保存的消息增多后，按先后读取不用先排序。
CREATE INDEX chat_messages_room ON chat_messages (site_id, room_id, seq);

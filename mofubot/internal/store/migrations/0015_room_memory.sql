-- remember 为 1 时记住这个聊天室里值得记的事，remembered_seq 是已经整理到的位置。升级前的消息不整理。
ALTER TABLE chat_rooms ADD COLUMN remember INTEGER NOT NULL DEFAULT 1;
ALTER TABLE chat_rooms ADD COLUMN remembered_seq INTEGER NOT NULL DEFAULT 0;
UPDATE chat_rooms SET remembered_seq = (SELECT COALESCE(MAX(seq), 0) FROM chat_messages);

-- 聊天室的记忆只用在同一个聊天室，任何查询都必须同时带上网站与聊天室。
CREATE TABLE room_memories (
  id           TEXT PRIMARY KEY,
  site_id      TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  room_id      TEXT NOT NULL,
  -- person 是说的是谁的发言者编号，空表示大家共同的事。
  person       TEXT NOT NULL,
  person_name  TEXT NOT NULL,
  content      TEXT NOT NULL,
  importance   INTEGER NOT NULL,
  -- sources 是依据的消息编号，其中一条撤回或修改后记忆随之删除。
  sources      TEXT NOT NULL DEFAULT '[]',
  -- authors 是依据的发言者编号。原消息到期清理后，仍能按本人要求删除。
  authors      TEXT NOT NULL DEFAULT '[]',
  updated_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX room_memories_room ON room_memories (site_id, room_id);

-- 要求不被记住的人。改变主意后 resumed_seq 是当时的位置，只记之后的消息。
CREATE TABLE forgotten_people (
  site_id      TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  person       TEXT NOT NULL,
  name         TEXT NOT NULL,
  resumed_seq  INTEGER,
  PRIMARY KEY (site_id, person)
) STRICT, WITHOUT ROWID;

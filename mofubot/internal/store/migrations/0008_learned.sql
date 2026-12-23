-- learn 为 1 时从这个聊天室学习说话习惯，learned_seq 是已经学到的位置。
ALTER TABLE chat_rooms ADD COLUMN learn INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chat_rooms ADD COLUMN learned_seq INTEGER NOT NULL DEFAULT 0;

CREATE TABLE learned (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  room_id     TEXT NOT NULL,
  -- expression 是某种情境下的说法，term 是小圈子里的词。
  kind        TEXT NOT NULL CHECK (kind IN ('expression', 'term')),
  -- subject 是情境或词，content 是说法或含义。
  subject     TEXT NOT NULL,
  content     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  -- seen 是学到同一内容的次数。
  seen        INTEGER NOT NULL DEFAULT 1,
  updated_at  INTEGER NOT NULL,
  UNIQUE (site_id, room_id, kind, subject)
) STRICT;

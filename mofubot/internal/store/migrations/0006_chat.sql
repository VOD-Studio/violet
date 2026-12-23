CREATE TABLE chat_rooms (
  site_id       TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  id            TEXT NOT NULL,
  name          TEXT NOT NULL DEFAULT '',
  direct        INTEGER NOT NULL DEFAULT 0,
  -- listen 为 1 时会旁听并主动插话，否则只在被 @ 时回复。
  listen        INTEGER NOT NULL DEFAULT 0,
  -- frequency 为空时使用网站的设置。
  frequency     REAL,
  paused_until  INTEGER NOT NULL DEFAULT 0,
  active_at     INTEGER NOT NULL,
  PRIMARY KEY (site_id, id)
) STRICT, WITHOUT ROWID;

-- 每个聊天室只保留最近一段消息，用来理解上下文。
CREATE TABLE chat_messages (
  seq          INTEGER PRIMARY KEY,
  site_id      TEXT NOT NULL,
  room_id      TEXT NOT NULL,
  id           TEXT NOT NULL,
  sender_id    TEXT NOT NULL,
  sender_name  TEXT NOT NULL,
  -- automated 与 self 标记自动账号和 MofuBot 自己。
  automated    INTEGER NOT NULL DEFAULT 0,
  self         INTEGER NOT NULL DEFAULT 0,
  text         TEXT NOT NULL,
  -- images 是对图片内容的描述。
  images       TEXT NOT NULL DEFAULT '',
  reply_to     TEXT NOT NULL DEFAULT '',
  sent_at      INTEGER NOT NULL,
  UNIQUE (site_id, room_id, id),
  FOREIGN KEY (site_id, room_id) REFERENCES chat_rooms(site_id, id) ON DELETE CASCADE
) STRICT;

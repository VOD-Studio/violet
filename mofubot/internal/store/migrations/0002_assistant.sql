CREATE TABLE providers (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  name        TEXT NOT NULL,
  base_url    TEXT NOT NULL DEFAULT '',
  api_key     TEXT NOT NULL DEFAULT '',
  headers     TEXT NOT NULL DEFAULT '',
  options     TEXT NOT NULL DEFAULT '{}',
  enabled     INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL
) STRICT;

CREATE TABLE models (
  id            TEXT PRIMARY KEY,
  provider_id   TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  model         TEXT NOT NULL,
  max_tokens    INTEGER NOT NULL DEFAULT 0,
  vision        INTEGER NOT NULL DEFAULT 0,
  extra         TEXT NOT NULL DEFAULT '{}',
  price_input   REAL NOT NULL DEFAULT 0,
  price_output  REAL NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
) STRICT;

-- 每个任务按 position 依次尝试，前一个失败时用后一个。
CREATE TABLE model_routes (
  task      TEXT NOT NULL,
  position  INTEGER NOT NULL,
  model_id  TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  PRIMARY KEY (task, position)
) STRICT, WITHOUT ROWID;

CREATE TABLE usage_log (
  id             INTEGER PRIMARY KEY,
  created_at     INTEGER NOT NULL,
  site_id        TEXT NOT NULL DEFAULT '',
  task           TEXT NOT NULL,
  model_id       TEXT NOT NULL,
  model_name     TEXT NOT NULL,
  input_tokens   INTEGER NOT NULL,
  output_tokens  INTEGER NOT NULL,
  cached_tokens  INTEGER NOT NULL,
  cost           REAL NOT NULL,
  duration_ms    INTEGER NOT NULL,
  error          TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX usage_log_time ON usage_log (created_at);

CREATE TABLE chunks (
  id            INTEGER PRIMARY KEY,
  document      INTEGER NOT NULL REFERENCES documents(rowid) ON DELETE CASCADE,
  site_id       TEXT NOT NULL,
  position      INTEGER NOT NULL,
  text          TEXT NOT NULL,
  vector        BLOB,
  vector_model  TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX chunks_document ON chunks (document);
CREATE INDEX chunks_vector ON chunks (site_id, vector_model);
CREATE VIRTUAL TABLE chunks_fts USING fts5 (title, body, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER chunks_deleted AFTER DELETE ON chunks BEGIN
  DELETE FROM chunks_fts WHERE rowid = old.id;
END;

CREATE TABLE personas (
  id          TEXT PRIMARY KEY,
  data        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
) STRICT;

CREATE TABLE site_settings (
  site_id  TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  data     TEXT NOT NULL
) STRICT;

CREATE TABLE conversations (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  owner       TEXT NOT NULL,
  title       TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX conversations_owner ON conversations (site_id, owner, updated_at DESC);

CREATE TABLE messages (
  id               INTEGER PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role             TEXT NOT NULL,
  text             TEXT NOT NULL,
  data             TEXT NOT NULL DEFAULT '{}',
  created_at       INTEGER NOT NULL
) STRICT;
CREATE INDEX messages_conversation ON messages (conversation_id, id);

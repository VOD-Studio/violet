CREATE TABLE agent_runs (
  id          TEXT PRIMARY KEY,
  -- 外部智能体的名称，删除它的设置后记录仍然可读。
  agent       TEXT NOT NULL,
  site_id     TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  owner       TEXT NOT NULL,
  task        TEXT NOT NULL,
  -- running、done、failed 或 stopped。
  status      TEXT NOT NULL,
  -- 它做过的事，JSON 数组。
  steps       TEXT NOT NULL DEFAULT '[]',
  result      TEXT NOT NULL DEFAULT '',
  started_at  INTEGER NOT NULL,
  ended_at    INTEGER
) STRICT;

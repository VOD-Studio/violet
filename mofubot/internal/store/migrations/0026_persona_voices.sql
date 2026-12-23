-- 每个人设在各个语音模型上使用的音色。内置人设不在 personas 表里，因此 persona_id 没有外键。
CREATE TABLE persona_voices (
  persona_id  TEXT NOT NULL,
  model_id    TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  voice       TEXT NOT NULL,
  PRIMARY KEY (persona_id, model_id)
) STRICT, WITHOUT ROWID;

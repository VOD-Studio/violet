-- 按人物特征自动选中的音色。记下来是因为音色库的排行每天在变，同一个人物不能隔天换一副嗓子。
CREATE TABLE voice_matches (
  model_id  TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  likeness  TEXT NOT NULL,
  voice     TEXT NOT NULL,
  PRIMARY KEY (model_id, likeness)
) STRICT, WITHOUT ROWID;

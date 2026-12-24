-- 网站登记的版本更新，JSON 数组，最新的在前。
ALTER TABLE sites ADD COLUMN releases TEXT NOT NULL DEFAULT '[]';
-- announce 为真时，更新后把更新日志发到这个群。
-- announced_at 是已经说过的网站版本的发布时间，announced_version 是已经说过的 MofuBot 版本，为空表示刚打开，还没有记下起点。
ALTER TABLE chat_rooms ADD COLUMN announce INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chat_rooms ADD COLUMN announced_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chat_rooms ADD COLUMN announced_version TEXT NOT NULL DEFAULT '';

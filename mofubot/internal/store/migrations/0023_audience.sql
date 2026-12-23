-- people 是 access 之外另行允许的用户 ID。
ALTER TABLE plugins ADD COLUMN people TEXT NOT NULL DEFAULT '[]';
-- rooms 是允许使用的聊天室，null 表示随 access 决定。
ALTER TABLE plugins ADD COLUMN rooms TEXT NOT NULL DEFAULT 'null';

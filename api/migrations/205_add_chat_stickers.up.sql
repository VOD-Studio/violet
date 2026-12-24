-- 自动账号发的表情图片按贴纸展示。
ALTER TABLE chat_messages ADD COLUMN sticker BOOLEAN NOT NULL DEFAULT FALSE;

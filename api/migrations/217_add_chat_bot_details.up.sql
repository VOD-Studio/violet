-- 回复里除正文和过程以外的内容：模型与用量、反问的选项、待同意的事、推荐。
ALTER TABLE chat_messages ADD COLUMN bot_details JSONB NOT NULL DEFAULT '{}'::jsonb;

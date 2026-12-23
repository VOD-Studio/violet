-- comments 标记帖子下的评论区：不出现在聊天室设置里，久未活动时整个清理。
ALTER TABLE chat_rooms ADD COLUMN comments INTEGER NOT NULL DEFAULT 0;

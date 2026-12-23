-- shared 为 1 时，本人同意聊天窗口与聊天室共用关于他的记忆。
ALTER TABLE memory_owners ADD COLUMN shared INTEGER NOT NULL DEFAULT 0;

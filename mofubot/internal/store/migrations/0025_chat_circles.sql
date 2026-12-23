-- circle 相同的群聊互通：共用记住的事和说法，也知道彼此最近在聊什么。为空表示不互通。
ALTER TABLE chat_rooms ADD COLUMN circle TEXT NOT NULL DEFAULT '';

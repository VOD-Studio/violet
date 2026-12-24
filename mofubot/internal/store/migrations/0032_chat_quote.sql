-- quote 是被引用的话，写成“名字：内容”，用于没有收到过原消息的情况。
ALTER TABLE chat_messages ADD COLUMN quote TEXT NOT NULL DEFAULT '';

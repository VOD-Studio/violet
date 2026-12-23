-- 群聊默认旁听，新的聊天室在写入时开启。
UPDATE chat_rooms SET listen = 1 WHERE direct = 0 AND comments = 0;

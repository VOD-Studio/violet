-- things 是内容里提到的人、事、物，提到同一样东西的记忆互相关联。每一项都必须原样出现在 content 里。
ALTER TABLE room_memories ADD COLUMN things TEXT NOT NULL DEFAULT '[]';
-- 内容改动后清空，由后台重新计算。
ALTER TABLE room_memories ADD COLUMN vector BLOB;
ALTER TABLE room_memories ADD COLUMN vector_model TEXT NOT NULL DEFAULT '';

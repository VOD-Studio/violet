-- added 为 1 的内容由管理员在后台添加，网站推送、删除和核对清单时都不涉及。
ALTER TABLE documents ADD COLUMN added INTEGER NOT NULL DEFAULT 0;

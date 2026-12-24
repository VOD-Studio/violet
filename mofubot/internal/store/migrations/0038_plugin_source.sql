-- 插件是从哪里装的：bundled、upload 或目录地址。空表示这一版之前装的，不知道来源。
ALTER TABLE plugins ADD COLUMN source TEXT NOT NULL DEFAULT '';

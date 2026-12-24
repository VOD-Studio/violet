-- 管理员上传的歌曲成品，点到时直接发出去。
CREATE TABLE songs (
	id TEXT PRIMARY KEY,
	hash TEXT NOT NULL UNIQUE,
	title TEXT NOT NULL,
	-- 同一首歌可以有几个版本，例如“原版”“抖音版”，可以为空。
	version TEXT NOT NULL DEFAULT '',
	-- names 是歌名的别的叫法，JSON 数组。
	names TEXT NOT NULL DEFAULT '[]',
	-- persona 是用哪个人设的声音唱的，为空时谁都能用。
	persona TEXT NOT NULL DEFAULT '',
	enabled INTEGER NOT NULL DEFAULT 1,
	uses INTEGER NOT NULL DEFAULT 0,
	used_at INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	mime TEXT NOT NULL,
	data BLOB NOT NULL
) STRICT;

-- 排队等着做的翻唱，做好后放进歌单并从这里删除。
CREATE TABLE covers (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	version TEXT NOT NULL DEFAULT '',
	-- names 是歌名的别的叫法，JSON 数组。
	names TEXT NOT NULL DEFAULT '[]',
	-- persona 是用哪个人设的声音唱。
	persona TEXT NOT NULL,
	-- start 小于 0 表示没有指定从哪里开始，seconds 为 0 表示唱到结尾。
	start REAL NOT NULL,
	seconds REAL NOT NULL,
	-- site 是在聊天室点歌的网站，后台添加的为空。
	site TEXT NOT NULL DEFAULT '',
	-- rooms 是等着听的聊天室，JSON 数组。
	rooms TEXT NOT NULL DEFAULT '[]',
	-- attempts 是开始做的次数，中途退出后会重新开始。
	attempts INTEGER NOT NULL DEFAULT 0,
	-- error 是没有做成的原因，为空时还在排队或正在做。
	error TEXT NOT NULL DEFAULT '',
	-- song 是做好后歌单里的编号，这时只剩发给聊天室。
	song TEXT NOT NULL DEFAULT '',
	-- lyrics 是现编的歌的歌词，做好后只发给聊天室，不进歌单。
	lyrics TEXT NOT NULL DEFAULT '',
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	-- data 是原曲，现编的歌做好后是成品。
	data BLOB NOT NULL
) STRICT;

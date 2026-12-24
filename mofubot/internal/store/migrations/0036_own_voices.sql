-- 自己做的音色。对方的服务里每个账号各有一份，录音留在这里，换到新的账号时用它重新做。
CREATE TABLE voices (
	id TEXT PRIMARY KEY,
	hash TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '',
	gender TEXT NOT NULL DEFAULT '',
	language TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	mime TEXT NOT NULL,
	data BLOB NOT NULL
) STRICT;
-- 一个音色在各个账号里的编号，没有做成时 remote 为空，error 是原因。
CREATE TABLE voice_copies (
	voice_id TEXT NOT NULL REFERENCES voices(id) ON DELETE CASCADE,
	-- account 是密钥的摘要。
	account TEXT NOT NULL,
	remote TEXT NOT NULL DEFAULT '',
	-- made 表示由 MofuBot 做出来，删除音色时一起删掉。账号里原来就有的不动。
	made INTEGER NOT NULL DEFAULT 0,
	error TEXT NOT NULL DEFAULT '',
	tried_at INTEGER NOT NULL,
	PRIMARY KEY (voice_id, account)
) STRICT, WITHOUT ROWID;
CREATE INDEX voice_copies_remote ON voice_copies(remote);

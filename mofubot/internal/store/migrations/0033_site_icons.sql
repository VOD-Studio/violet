-- 回答里出现过的网站和它们的图标。只为这里有的网站取图标，免得被人当作通用代理。
CREATE TABLE site_icons (
	host TEXT PRIMARY KEY,
	mime TEXT NOT NULL DEFAULT '',
	data BLOB,
	-- 上次去取的时间，0 表示还没取过。取不到时 data 为空。
	fetched_at INTEGER NOT NULL DEFAULT 0
) STRICT;

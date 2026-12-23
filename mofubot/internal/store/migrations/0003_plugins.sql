CREATE TABLE plugins (
    id         TEXT PRIMARY KEY,
    enabled    INTEGER NOT NULL DEFAULT 0,
    -- access 为 all、users 或 admins
    access     TEXT    NOT NULL DEFAULT 'all',
    -- sites 是允许使用的网站，空数组表示全部
    sites      TEXT    NOT NULL DEFAULT '[]',
    -- config 整体加密，其中可能含有密钥
    config     TEXT    NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);

-- 194: 手记转文章草稿的来源关系（#853）
-- 一条手记至多转出一篇文章，一篇文章至多来自一条手记；任一侧物理删除时关系随之消失，
-- 文章进回收站时关系保留，重复转换会指向回收站里的那篇。
CREATE TABLE IF NOT EXISTS note_post_drafts (
    note_id    UUID        NOT NULL PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
    post_id    UUID        NOT NULL UNIQUE REFERENCES posts(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 195: 公开主页可分别关闭评论与批注的展示（#856）；默认展示，关闭后动态、计数与获赞同步排除。
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS profile_hide_comments boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS profile_hide_annotations boolean NOT NULL DEFAULT false;

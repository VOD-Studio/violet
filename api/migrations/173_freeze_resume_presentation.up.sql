ALTER TABLE resume_revisions
    ADD COLUMN title VARCHAR(120),
    ADD COLUMN locale VARCHAR(35);

-- 旧快照已经保存文档、模板与主题，但没有记录当时的标题与语言。
-- 只能在升级时固定一次现有值；之后公开读取与历史恢复都不再借用工作稿。
UPDATE resume_revisions v
SET title = r.title, locale = r.locale
FROM resumes r
WHERE v.resume_id = r.id;

ALTER TABLE resume_revisions
    ALTER COLUMN title SET NOT NULL,
    ALTER COLUMN locale SET NOT NULL;

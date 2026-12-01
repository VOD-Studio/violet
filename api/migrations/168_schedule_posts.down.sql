-- 回滚只丢弃计划，不丢失文章，也不把它们提前公开。
UPDATE posts SET status = 'draft', scheduled_at = NULL WHERE status = 'scheduled';

DROP INDEX idx_posts_scheduled_due;
ALTER TABLE posts
    DROP CONSTRAINT posts_schedule_state_check,
    DROP COLUMN scheduled_at;

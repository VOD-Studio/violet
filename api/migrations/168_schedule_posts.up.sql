ALTER TABLE posts
    ADD COLUMN scheduled_at TIMESTAMPTZ,
    ADD CONSTRAINT posts_schedule_state_check CHECK (
        (status = 'scheduled' AND scheduled_at IS NOT NULL AND published_at IS NULL AND deleted_at IS NULL)
        OR (status IN ('draft', 'published', 'archived') AND scheduled_at IS NULL)
    );

CREATE INDEX idx_posts_scheduled_due ON posts (scheduled_at, id)
    WHERE status = 'scheduled' AND deleted_at IS NULL;

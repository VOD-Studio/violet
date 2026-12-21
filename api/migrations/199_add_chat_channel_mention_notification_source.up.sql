-- 站内通知来源新增频道提及：公开频道里被点名提及的人收一条铃铛通知
-- 约束值清单与 domain/notification/entity.go 的 validSourceTypes 同步。
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS chk_notifications_source_type;
ALTER TABLE notifications ADD CONSTRAINT chk_notifications_source_type
    CHECK (source_type IN (
        'subscription_failed', 'subscription_succeeded',
        'friendlink_applied', 'friendlink_reviewed',
        'comment_approved', 'comment_created', 'comment_pending', 'comment_rejected',
        'user_registered', 'account_security', 'chat_room_invited', 'chat_channel_mentioned',
        'tweet_liked', 'tweet_quoted', 'tweet_commented', 'tweet_comment_replied',
        'window_knocked', 'announcement'
    ));

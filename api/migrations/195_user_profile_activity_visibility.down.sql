ALTER TABLE users
    DROP COLUMN IF EXISTS profile_hide_annotations,
    DROP COLUMN IF EXISTS profile_hide_comments;

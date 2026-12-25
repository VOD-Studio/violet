-- 已发出的准入策略不撤回，机器人仍能加入。
ALTER TABLE users DROP COLUMN IF EXISTS federation_is_bot;

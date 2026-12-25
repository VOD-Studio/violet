-- 测试模型时实际检查的任务，空表示让模型写了一段文字，或者不是测试。
ALTER TABLE usage_log ADD COLUMN probe TEXT NOT NULL DEFAULT '';

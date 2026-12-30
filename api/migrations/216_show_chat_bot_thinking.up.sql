-- 之前思考步骤不看这个开关就发给网页，默认打开才和一直以来的样子相同。
ALTER TABLE chat_bots ALTER COLUMN show_thinking SET DEFAULT TRUE;
UPDATE chat_bots SET show_thinking = TRUE;

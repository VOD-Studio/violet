-- 以前直接记下带网址的错误，换成现在的说法。当时没有区分请求有没有发出去。
UPDATE usage_log SET error = '对方服务器没有答完就断开了连接' WHERE error LIKE '%": EOF' OR error LIKE '%": unexpected EOF';

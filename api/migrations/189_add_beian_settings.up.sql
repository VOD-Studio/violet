-- 预置站点备案号设置项（默认写入 ICP 备案号，公安联网备案留空按需启用）
INSERT INTO site_settings (key, value) VALUES
    ('icp_number', '皖ICP备2025106353号'),
    ('police_beian', '')
ON CONFLICT (key) DO NOTHING;

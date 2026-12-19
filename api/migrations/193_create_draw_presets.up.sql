-- 193: 抽签短链预设配置

CREATE TABLE draw_presets (
    code       VARCHAR(16) PRIMARY KEY,
    payload    JSONB       NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_draw_presets_expires_at ON draw_presets (expires_at);

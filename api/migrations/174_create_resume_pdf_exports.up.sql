-- 简历 PDF 渲染内容寻址缓存表：按 cache_key（文档+模板+主题+脱敏+水印+渲染器版本）复用生成产物。
CREATE TABLE resume_pdf_exports (
    id UUID PRIMARY KEY,
    resume_id UUID NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
    cache_key VARCHAR(64) NOT NULL UNIQUE,
    status VARCHAR(20) NOT NULL DEFAULT 'ready'
        CHECK (status IN ('pending', 'rendering', 'ready', 'failed')),
    storage_key VARCHAR(255) NOT NULL DEFAULT '',
    file_size BIGINT NOT NULL DEFAULT 0 CHECK (file_size >= 0),
    page_count INTEGER NOT NULL DEFAULT 0 CHECK (page_count >= 0),
    error_message TEXT NOT NULL DEFAULT '',
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_resume_pdf_exports_resume
    ON resume_pdf_exports (resume_id);

CREATE INDEX idx_resume_pdf_exports_expires
    ON resume_pdf_exports (expires_at);

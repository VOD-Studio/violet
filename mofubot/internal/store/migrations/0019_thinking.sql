-- thinking 是思考设置：off、low、medium、high 或 max，空字符串表示由模型决定。
ALTER TABLE models ADD COLUMN thinking TEXT NOT NULL DEFAULT '';

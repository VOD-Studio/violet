package model

import (
	"time"

	"gorm.io/datatypes"
)

// DrawPreset 映射 draw_presets 表，保存短链码与完整抽签配置快照。
type DrawPreset struct {
	Code      string         `gorm:"primaryKey;type:varchar(16)"`
	Payload   datatypes.JSON `gorm:"type:jsonb;not null"`
	CreatedAt time.Time      `gorm:"not null"`
	ExpiresAt time.Time      `gorm:"not null;index"`
}

func (DrawPreset) TableName() string { return "draw_presets" }

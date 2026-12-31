package model

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// Diary 莫芙日记表持久化模型（对应 diaries 表，migration 219）。
type Diary struct {
	ID          uuid.UUID                   `gorm:"type:uuid;primaryKey"`
	AuthorID    uuid.UUID                   `gorm:"type:uuid;column:author_id;not null"`
	DiaryDate   string                      `gorm:"type:varchar(10);column:diary_date;not null"`
	Title       string                      `gorm:"type:varchar(120);not null;default:''"`
	ContentMD   string                      `gorm:"type:text;column:content_md;not null"`
	ContentHTML string                      `gorm:"type:text;column:content_html;not null;default:''"`
	Mood        string                      `gorm:"type:varchar(40);not null;default:''"`
	Images      datatypes.JSONSlice[string] `gorm:"type:jsonb;not null;default:'[]'"`
	CreatedAt   time.Time                   `gorm:"not null;default:CURRENT_TIMESTAMP"`
	UpdatedAt   time.Time                   `gorm:"not null;default:CURRENT_TIMESTAMP"`
}

func (Diary) TableName() string { return "diaries" }

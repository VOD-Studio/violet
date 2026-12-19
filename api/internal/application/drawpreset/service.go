// Package drawpreset 编排抽签短链预设的创建与匿名读取用例。
package drawpreset

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	domain "violet-api/internal/domain/drawpreset"
	"violet-api/internal/domain/shared"
)

const maxCodeGenerateAttempts = 5

// CreateOutput 创建短链预设后的返回结构。
type CreateOutput struct {
	Code      string    `json:"code"`
	ExpiresAt time.Time `json:"expires_at"`
}

// PresetOutput 公开读取短链预设的返回结构。
type PresetOutput struct {
	Code      string          `json:"code"`
	Payload   json.RawMessage `json:"payload"`
	ExpiresAt time.Time       `json:"expires_at"`
}

// Service 抽签短链预设应用服务。
type Service struct {
	repo    domain.Repository
	now     func() time.Time
	genCode func() (string, error)
}

// NewService 构造抽签短链应用服务。
func NewService(repo domain.Repository) *Service {
	return &Service{
		repo: repo,
		now:  time.Now,
		genCode: func() (string, error) {
			return domain.GenerateCode(domain.DefaultCodeLength)
		},
	}
}

// Create 校验配置快照、分配不冲突的短码并持久化。
func (s *Service) Create(ctx context.Context, payload []byte) (*CreateOutput, error) {
	normalized, err := domain.NormalizePayload(payload)
	if err != nil {
		return nil, err
	}

	now := s.now().UTC()
	for range maxCodeGenerateAttempts {
		code, err := s.genCode()
		if err != nil {
			return nil, err
		}
		preset, err := domain.NewPreset(code, normalized, now, domain.DefaultTTL)
		if err != nil {
			return nil, err
		}
		err = s.repo.Create(ctx, preset)
		if err == nil {
			return &CreateOutput{
				Code:      preset.Code,
				ExpiresAt: preset.ExpiresAt,
			}, nil
		}
		if errors.Is(err, domain.ErrCodeConflict) {
			continue
		}
		return nil, err
	}
	return nil, shared.Internal("生成唯一抽签短码失败，请重试", domain.ErrCodeConflict)
}

// Get 按短码读取未过期的预设快照；非法短码、记录缺失或已过期均返回 404，不泄露存在性差异。
func (s *Service) Get(ctx context.Context, rawCode string) (*PresetOutput, error) {
	code, err := domain.ParseCode(rawCode)
	if err != nil {
		return nil, shared.NotFound("抽签预设")
	}
	preset, err := s.repo.FindByCode(ctx, code)
	if err != nil {
		return nil, err
	}
	if preset.IsExpired(s.now().UTC()) {
		return nil, shared.NotFound("抽签预设")
	}
	return &PresetOutput{
		Code:      preset.Code,
		Payload:   json.RawMessage(preset.Payload),
		ExpiresAt: preset.ExpiresAt,
	}, nil
}

package models

import (
	"context"
	"log/slog"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

const (
	presetWait    = 10 * time.Second
	presetMaxWait = time.Hour
)

// Preset 添加和 MofuBot 一起部署的服务，连不上时隔一段时间再试，直到加好或 ctx 取消。
// 每种只加一次，管理员删掉以后不会再出现。
func (s *Service) Preset(ctx context.Context, kind, address string) {
	for wait := presetWait; ; wait = min(wait*2, presetMaxWait) {
		err := s.preset(ctx, kind, address)
		if err == nil || ctx.Err() != nil {
			return
		}
		slog.Info("部署时指定的服务还连不上，稍后再试", "kind", kind, "error", err)
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

func (s *Service) preset(ctx context.Context, kind, address string) error {
	key, done := "preset_"+kind, false
	if err := s.db.Setting(ctx, key, &done); err != nil || done {
		return err
	}
	providers, err := s.Providers(ctx)
	if err != nil {
		return err
	}
	for _, p := range providers {
		if p.Kind == kind && strings.TrimRight(p.BaseURL, "/") == strings.TrimRight(address, "/") {
			return s.db.SetSetting(ctx, key, true)
		}
	}
	// 连得上才添加，否则自动分配会失败，要等到第二天。
	client, err := llm.KindOf(kind).New(llm.ProviderConfig{BaseURL: address})
	if err != nil {
		return err
	}
	if lister, ok := client.(llm.Lister); ok {
		if _, err := lister.List(ctx); err != nil {
			return err
		}
	}
	if _, err := s.SaveProvider(ctx, Provider{Kind: kind, BaseURL: address, Enabled: true}); err != nil {
		return err
	}
	return s.db.SetSetting(ctx, key, true)
}

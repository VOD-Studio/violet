// Package app 装配全部服务，主程序与测试共用。
package app

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"path/filepath"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/broker"
	"github.com/VOD-Studio/mofubot/internal/config"
	"github.com/VOD-Studio/mofubot/internal/httpapi"
	"github.com/VOD-Studio/mofubot/internal/knowledge"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/plugin"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/web"
)

// App 是装配完成的服务。
type App struct {
	Handler   http.Handler
	Sites     *site.Service
	Broker    *broker.Broker
	Assistant *assistant.Assistant
	Plugins   *plugin.Manager

	db *store.DB
}

// New 打开数据库、准备预设站点并装配服务。
func New(ctx context.Context, cfg *config.Config) (*App, error) {
	box, err := secret.NewBox(cfg.SecretKey)
	if err != nil {
		return nil, err
	}
	db, err := store.Open(ctx, filepath.Join(cfg.DataDir, "mofubot.db"))
	if err != nil {
		return nil, err
	}
	modelService := models.NewService(db, box)
	index := knowledge.New(db, modelService)
	sites := site.NewService(db, index)
	for name, key := range cfg.Sites {
		if _, err := sites.EnsureKey(ctx, name, key); err != nil {
			return nil, errors.Join(fmt.Errorf("准备站点 %s: %w", name, err), db.Close())
		}
	}
	calls := broker.New(db, func() string {
		b := make([]byte, 12)
		_, _ = rand.Read(b)
		return hex.EncodeToString(b)
	})
	plugins, err := plugin.NewManager(db, box, cfg.DataDir, modelService, index)
	if err == nil {
		plugins.Version = cfg.Version
		err = plugins.Open(ctx)
	}
	if err != nil {
		return nil, errors.Join(fmt.Errorf("读取插件: %w", err), db.Close())
	}
	bot := &assistant.Assistant{
		DB: db, Sites: sites, Broker: calls, Models: modelService, Knowledge: index,
		Personas: persona.NewService(db), Settings: settings.NewService(db),
		Extensions: []assistant.Extension{plugins},
	}
	return &App{
		Sites: sites, Broker: calls, Assistant: bot, Plugins: plugins, db: db,
		Handler: httpapi.New(httpapi.Deps{Sites: sites, Broker: calls, AdminToken: cfg.AdminToken, Assistant: bot, Plugins: plugins, Assets: web.Files(), TrustProxy: cfg.TrustProxy}),
	}, nil
}

// Run 执行后台任务直到 ctx 取消。
func (a *App) Run(ctx context.Context) {
	go a.Assistant.Knowledge.Run(ctx)
	tick := time.NewTicker(6 * time.Hour)
	defer tick.Stop()
	for {
		if err := a.Assistant.Cleanup(ctx); err != nil && ctx.Err() == nil {
			slog.Error("清理过期对话失败", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// Close 等待进行中的对话结束并关闭数据库。
func (a *App) Close(ctx context.Context) error {
	a.Assistant.Wait(ctx)
	a.Plugins.Close()
	return a.db.Close()
}

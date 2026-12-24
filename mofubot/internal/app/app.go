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

	"github.com/VOD-Studio/mofubot"
	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/broker"
	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/config"
	"github.com/VOD-Studio/mofubot/internal/connect"
	"github.com/VOD-Studio/mofubot/internal/cover"
	"github.com/VOD-Studio/mofubot/internal/draw"
	"github.com/VOD-Studio/mofubot/internal/files"
	"github.com/VOD-Studio/mofubot/internal/httpapi"
	"github.com/VOD-Studio/mofubot/internal/journal"
	"github.com/VOD-Studio/mofubot/internal/knowledge"
	"github.com/VOD-Studio/mofubot/internal/memory"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/mood"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/platform"
	"github.com/VOD-Studio/mofubot/internal/plugin"
	"github.com/VOD-Studio/mofubot/internal/reminder"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/songbook"
	"github.com/VOD-Studio/mofubot/internal/spend"
	"github.com/VOD-Studio/mofubot/internal/sticker"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/internal/updates"
	"github.com/VOD-Studio/mofubot/internal/voice"
	"github.com/VOD-Studio/mofubot/web"
)

// App 是装配完成的服务。
type App struct {
	Reminders   *reminder.Service
	Handler     http.Handler
	Sites       *site.Service
	Broker      *broker.Broker
	Assistant   *assistant.Assistant
	Plugins     *plugin.Manager
	Memory      *memory.Service
	Chat        *chat.Service
	Connections *connect.Service
	Journal     *journal.Service
	Platforms   *platform.Service
	Updates     *updates.Service
	Covers      *cover.Service

	stickers *sticker.Service
	coverURL string
	db       *store.DB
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
	modelService.PriceTable = cfg.PriceTable
	modelService.OpenPrices(filepath.Join(cfg.DataDir, "prices.json"))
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
	connections := connect.New(db, box)
	plugins, err := plugin.NewManager(db, box, cfg.DataDir, modelService, index)
	if err == nil {
		plugins.Version, plugins.Bundle, plugins.Render = cfg.Version, cfg.PluginBundle, connections.Render
		err = plugins.Open(ctx)
	}
	if err != nil {
		return nil, errors.Join(fmt.Errorf("读取插件: %w", err), db.Close())
	}
	plugins.UpgradeBundled(ctx)
	documents := &files.Service{DB: db, DataDir: cfg.DataDir}
	connections.Version, connections.Source, connections.Workspace = cfg.Version, modelService, documents.WorkspaceDir()
	if err := connections.Open(ctx); err != nil {
		return nil, errors.Join(fmt.Errorf("读取外部连接: %w", err), db.Close())
	}
	siteSettings := settings.NewService(db)
	memories, stickers := memory.New(db, modelService, siteSettings), sticker.New(db, modelService)
	stickers.DefaultKit = cfg.StickerKit
	reminders := &reminder.Service{DB: db, Settings: siteSettings}
	quota, songs := &models.Quota{Models: modelService}, &songbook.Service{DB: db}
	changes := &updates.Service{Sites: sites, Own: updates.Parse(mofubot.Changelog)}
	singer := &voice.Service{Models: modelService, Settings: siteSettings, Quota: quota, Songs: songs}
	bot := &assistant.Assistant{
		Moods: &mood.Service{DB: db, Models: modelService},
		DB:    db, Sites: sites, Broker: calls, Models: modelService, Knowledge: index,
		Personas: persona.NewService(db), Settings: siteSettings,
		Extensions: []assistant.Extension{memories, stickers, reminders, connections, documents, &draw.Service{Models: modelService, Settings: siteSettings, Quota: quota},
			singer, &spend.Service{Models: modelService, Settings: siteSettings, Sites: sites}, changes, plugins},
	}
	reminders.Assistant, bot.Met = bot, connections.Met
	rooms := &chat.Service{DB: db, Assistant: bot, Broker: calls, Stickers: stickers, Memory: memories}
	bot.Extensions = append(bot.Extensions, rooms)
	calls.Decided, changes.Chat = rooms.Decided, rooms
	platforms := &platform.Service{DB: db, Box: box, Sites: sites, Chat: rooms, Broker: calls, Version: cfg.Version}
	rooms.Outlet = platforms
	covers := &cover.Service{DB: db, Models: modelService, Songs: songs, Personas: bot.Personas, Sites: sites, Chat: rooms, Broker: calls, Timbre: voice.Of}
	singer.Covers = covers
	diary := &journal.Service{DB: db, Assistant: bot, Broker: calls, Chat: rooms}
	return &App{
		Sites: sites, Broker: calls, Assistant: bot, Plugins: plugins, Memory: memories, Chat: rooms, Connections: connections, Reminders: reminders, Journal: diary, Platforms: platforms, Updates: changes, Covers: covers, stickers: stickers, coverURL: cfg.CoverURL, db: db,
		Handler: httpapi.New(httpapi.Deps{Sites: sites, Broker: calls, AdminToken: cfg.AdminToken, Assistant: bot, Plugins: plugins, Memory: memories, Stickers: stickers, Songs: songs, Covers: covers, Chat: rooms, Connections: connections, Reminders: reminders, Journal: diary, Platforms: platforms, Files: documents, Logs: cfg.Logs, DataDir: cfg.DataDir, Version: cfg.Version, Build: cfg.Build, Started: time.Now(), Assets: web.Files(), TrustProxy: cfg.TrustProxy}),
	}, nil
}

// Run 执行后台任务直到 ctx 取消。
func (a *App) Run(ctx context.Context) {
	go a.stickers.Run(ctx)
	go a.Platforms.Run(ctx)
	go a.Assistant.Models.Run(ctx)
	if a.coverURL != "" {
		go a.Assistant.Models.Preset(ctx, "cover", a.coverURL)
	}
	go a.Assistant.Knowledge.Run(ctx)
	go a.every(ctx, 10*time.Minute, "整理记忆", a.Memory.Sweep)
	go a.every(ctx, 20*time.Second, "送达提醒", a.Reminders.Deliver)
	go a.every(ctx, 5*time.Second, "做翻唱", a.Covers.Tick)
	go a.every(ctx, 20*time.Second, "发出翻唱", a.Covers.Deliver)
	go a.every(ctx, 5*time.Minute, "写日记", a.Journal.Tick)
	go a.every(ctx, 30*time.Second, "发出更新日志", a.Updates.Tick)
	go a.every(ctx, 6*time.Hour, "清理聊天记录", a.Chat.Cleanup)
	a.every(ctx, 6*time.Hour, "清理过期对话", a.Assistant.Cleanup)
}

// every 立即执行一次任务，之后按间隔重复，直到 ctx 取消。
func (a *App) every(ctx context.Context, interval time.Duration, name string, task func(context.Context) error) {
	tick := time.NewTicker(interval)
	defer tick.Stop()
	for {
		if err := task(ctx); err != nil && ctx.Err() == nil {
			slog.Error(name+"失败", "error", err)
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
	a.Chat.Wait(ctx)
	a.Assistant.Wait(ctx)
	a.Plugins.Close()
	a.Connections.Close()
	return a.db.Close()
}

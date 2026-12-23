// Command mofubot 启动 MofuBot 服务。
package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/VOD-Studio/mofubot/conformance"
	"github.com/VOD-Studio/mofubot/internal/broker"
	"github.com/VOD-Studio/mofubot/internal/config"
	"github.com/VOD-Studio/mofubot/internal/httpapi"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/store"
)

// version 由构建参数注入。
var version = "dev"

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "mofubot:", err)
		stop()
		os.Exit(1)
	}
}

const usage = `用法:
  mofubot serve              启动服务（默认）
  mofubot site add <名称>    登记一个网站并输出站点密钥
  mofubot check <名称>       检查一个已连接的网站是否符合接入协议
  mofubot health             检查本机服务是否正常
  mofubot version            输出版本`

func run(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("mofubot", flag.ContinueOnError)
	fs.Usage = func() { fmt.Fprintln(fs.Output(), usage) }
	if err := fs.Parse(args); err != nil {
		return err
	}
	switch cmd := fs.Arg(0); cmd {
	case "version":
		fmt.Println(version)
		return nil
	case "", "serve", "site", "health", "check":
		cfg, err := config.Load(os.Getenv)
		if err != nil {
			return err
		}
		switch cmd {
		case "health":
			return health(ctx, cfg.Addr)
		case "check":
			return check(ctx, cfg, fs.Args()[1:])
		case "site":
			return addSite(ctx, cfg, fs.Args()[1:])
		}
		return serve(ctx, cfg)
	default:
		return fmt.Errorf("未知命令 %q\n%s", cmd, usage)
	}
}

func localURL(addr string) string {
	if addr[0] == ':' {
		addr = "127.0.0.1" + addr
	}
	return "http://" + addr
}

func check(ctx context.Context, cfg *config.Config, args []string) error {
	if len(args) != 1 {
		return errors.New(usage)
	}
	endpoint := os.Getenv("MOFUBOT_ENDPOINT")
	if endpoint == "" {
		endpoint = localURL(cfg.Addr)
	}
	problems, err := conformance.Check(ctx, conformance.Target{Endpoint: endpoint, AdminToken: cfg.AdminToken, SiteName: args[0]})
	if err != nil {
		return err
	}
	for _, p := range problems {
		fmt.Println("✗", p)
	}
	if len(problems) > 0 {
		return fmt.Errorf("发现 %d 个问题", len(problems))
	}
	fmt.Printf("✓ %s 符合接入协议\n", args[0])
	return nil
}

func health(ctx context.Context, addr string) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, localURL(addr)+"/healthz", nil)
	if err != nil {
		return err
	}
	resp, err := (&http.Client{Transport: &http.Transport{Proxy: nil}}).Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("健康检查返回 %s", resp.Status)
	}
	return nil
}

func addSite(ctx context.Context, cfg *config.Config, args []string) error {
	if len(args) != 2 || args[0] != "add" {
		return errors.New(usage)
	}
	db, err := store.Open(ctx, filepath.Join(cfg.DataDir, "mofubot.db"))
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()
	created, key, err := site.NewService(db, nil).Create(ctx, args[1])
	if err != nil {
		return err
	}
	fmt.Printf("站点 ID：%s\n站点密钥（只显示一次）：%s\n", created.ID, key)
	return nil
}

func serve(ctx context.Context, cfg *config.Config) error {
	db, err := store.Open(ctx, filepath.Join(cfg.DataDir, "mofubot.db"))
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()

	sites := site.NewService(db, nil)
	for name, key := range cfg.Sites {
		if _, err := sites.EnsureKey(ctx, name, key); err != nil {
			return fmt.Errorf("准备站点 %s: %w", name, err)
		}
	}
	newID := func() string {
		b := make([]byte, 12)
		_, _ = rand.Read(b)
		return hex.EncodeToString(b)
	}
	server := &http.Server{
		Addr: cfg.Addr,
		Handler: httpapi.New(httpapi.Deps{
			Sites: sites, Broker: broker.New(db, newID), AdminToken: cfg.AdminToken,
		}),
		ReadHeaderTimeout: 10 * time.Second,
	}
	errc := make(chan error, 1)
	go func() { errc <- server.ListenAndServe() }()
	slog.Info("MofuBot 已启动", "addr", cfg.Addr, "version", version, "data", cfg.DataDir)
	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	return server.Shutdown(shutdown)
}

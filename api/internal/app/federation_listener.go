package app

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"time"

	"violet-api/config"
)

func serveWithFederation(ctx context.Context, cfg *config.Config, public, adapter http.Handler) error {
	if adapter == nil {
		return serveHTTP(ctx, cfg, public)
	}
	addr, err := cfg.Kizuna.ListenerAddress(ctx)
	if err != nil {
		return fmt.Errorf("解析 Kizuna 内网监听地址: %w", err)
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return fmt.Errorf("启动 Kizuna 内网监听: %w", err)
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	server := &http.Server{Handler: adapter, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second,
		WriteTimeout: 40 * time.Second, IdleTimeout: 60 * time.Second, BaseContext: func(net.Listener) context.Context { return ctx }}
	finished := make(chan error, 1)
	go func() {
		finished <- server.Serve(listener)
		cancel()
	}()
	publicErr := serveHTTP(ctx, cfg, public)
	cancel()
	shutdown, done := context.WithTimeout(context.Background(), 5*time.Second)
	defer done()
	if err := server.Shutdown(shutdown); err != nil {
		_ = server.Close()
	}
	if err := <-finished; err != nil && !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("内网 Kizuna 监听: %w", err)
	}
	return publicErr
}

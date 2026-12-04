// Command resume-renderer 运行独立内网无头 Chromium PDF 渲染服务。
//
// 该二进制与主站 `cmd/server` 共享 Go 工具链与依赖管理，但在独立无外网容器中运行，
// 通过 `POST /internal/render` 与 `GET /health` 为主站提供简历矢量 PDF 渲染能力。
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"violet-api/internal/infrastructure/resumerenderer"

	"github.com/rs/zerolog"
)

func main() {
	logger := zerolog.New(os.Stdout).With().Timestamp().Str("service", "resume-renderer").Logger()

	cfg, err := resumerenderer.LoadConfigFromEnv()
	if err != nil {
		logger.Fatal().Err(err).Msg("failed to load resume-renderer config")
	}

	pool, err := resumerenderer.NewPool(cfg, logger)
	if err != nil {
		logger.Fatal().Err(err).Msg("failed to initialize renderer pool")
	}

	// 启动时预热 Chromium，若失败只记录告警（允许容器启动后按需重试拉起）。
	warmupCtx, warmupCancel := context.WithTimeout(context.Background(), 20*time.Second)
	if err := pool.Warmup(warmupCtx); err != nil {
		logger.Warn().Err(err).Msg("initial chromium warmup failed; will retry lazily on first render")
	}
	warmupCancel()

	server := &http.Server{
		Addr:              fmt.Sprintf(":%d", cfg.Port),
		Handler:           resumerenderer.NewHandler(pool, cfg, logger),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      cfg.MaxRenderTimeout + 10*time.Second,
		IdleTimeout:       60 * time.Second,
	}

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	errCh := make(chan error, 1)
	go func() {
		logger.Info().
			Int("port", cfg.Port).
			Str("print_base_url", cfg.PrintBaseURL).
			Int("max_concurrent", cfg.MaxConcurrent).
			Int("max_queue", cfg.MaxQueue).
			Int64("max_jobs_per_browser", cfg.MaxJobsPerBrowser).
			Int("max_browser_rss_mb", cfg.MaxBrowserRssMB).
			Str("renderer_version", cfg.RendererVersion).
			Msg("resume-renderer listening")
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	select {
	case sig := <-sigCh:
		logger.Info().Str("signal", sig.String()).Msg("received shutdown signal")
	case err := <-errCh:
		logger.Error().Err(err).Msg("http server exited unexpectedly")
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	if err := server.Shutdown(shutdownCtx); err != nil {
		logger.Error().Err(err).Msg("http server graceful shutdown error")
	}
	if err := pool.Close(shutdownCtx); err != nil {
		logger.Error().Err(err).Msg("chromium pool close error")
	}
	logger.Info().Msg("resume-renderer stopped cleanly")
}

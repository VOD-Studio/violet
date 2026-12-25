package mofubot

import (
	"context"
	"fmt"
	"io"
	"net/http"

	app "violet-api/internal/application/mofubot"
	"violet-api/internal/infrastructure/ssrf"
)

// Audio 下载点歌用的原曲，只连接公网地址。
type Audio struct{ client *http.Client }

var _ app.AudioFetcher = (*Audio)(nil)

// NewAudio 的下载时限由调用方的 ctx 决定。
func NewAudio() *Audio { return &Audio{&http.Client{Transport: ssrf.NewSafeTransport()}} }

// FetchAudio 见 app.AudioFetcher。
func (a *Audio) FetchAudio(ctx context.Context, address string, limit int64) ([]byte, error) {
	target, err := ssrf.ValidateURL(address)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return nil, err
	}
	resp, err := a.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("下载音频失败：HTTP %d", resp.StatusCode)
	}
	return io.ReadAll(ssrf.LimitBody(resp.Body, limit))
}

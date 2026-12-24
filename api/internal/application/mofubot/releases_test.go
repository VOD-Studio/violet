package mofubot

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestReleasesStopAtTheRunningVersion(t *testing.T) {
	s, site, _ := setup(t)
	s.cfg.Version = "2.1.0"
	site.responses["GET /releases"] = Response{Status: 200, Body: []byte(`{"data":{"current_version":"v2.2.0","releases":[
		{"tag":"v2.2.0","published_at":"2026-01-03T00:00:00Z","categories":[{"label":"新增","items":["还没有上线"]}]},
		{"tag":"v2.1.0","published_at":"2026-01-02T00:00:00Z","categories":[
			{"label":"新增","items":["**web/chat:** 可以搜索 \u0060消息\u0060 ([#12](https://x/12))","**api:** 可以搜索 \u0060消息\u0060","支持[双指缩放](https://x), closes [#3](https://x/3) [#4](https://x/4)"]},
			{"label":"修复","items":[]}]},
		{"tag":"v2.0.0","published_at":"2026-01-01T00:00:00Z","categories":[]}]}}`)}

	want := []Release{{Version: "2.1.0", PublishedAt: time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC), URL: "/changelog", Sections: []ReleaseSection{{Title: "新增", Changes: []string{"可以搜索 消息", "支持双指缩放"}}}}}
	list, err := s.releases(t.Context())
	require.NoError(t, err)
	require.Equal(t, want, list)

	s.cfg.Version = "dev"
	list, err = s.releases(t.Context())
	require.NoError(t, err)
	require.Equal(t, "2.2.0", list[0].Version)
	require.Empty(t, site.requests[0].SessionID, "必须以访客身份读取")
}

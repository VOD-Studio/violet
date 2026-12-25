package mofubot

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	domainmusic "violet-api/internal/domain/music"
	"violet-api/internal/domain/shared"
)

type fakeSongs map[string]domainmusic.SongURL

func (f fakeSongs) FindFeatured(_ context.Context, title, _, _ string) (domainmusic.Song, error) {
	if title == "没有" {
		return domainmusic.Song{}, shared.NotFound("这首歌")
	}
	return domainmusic.Song{ID: title, Name: title + "（Live）"}, nil
}

func (f fakeSongs) SongURL(_ context.Context, id, level string) (domainmusic.SongURL, error) {
	return f[id+" "+level], nil
}

type fakeAudio struct{}

func (fakeAudio) FetchAudio(_ context.Context, address string, _ int64) ([]byte, error) {
	if address == "broken" {
		return nil, errors.New("连接中断")
	}
	return []byte(address), nil
}

func TestProvideRequestedSong(t *testing.T) {
	s, _, bot := setup(t)
	source := func(address string, size int64, trial bool) domainmusic.SongURL {
		return domainmusic.SongURL{URL: &address, Playable: true, Trial: trial, Format: "mp3", Size: size}
	}
	s.WithSongs(fakeSongs{
		"晴天 exhigh": source("high", 9<<20, false),
		"长歌 exhigh": source("high", 21<<20, false), "长歌 standard": source("low", 8<<20, false),
		"断线 exhigh": source("broken", 1, false), "断线 standard": source("broken", 1, false),
		"试听 exhigh": source("high", 1<<20, true),
	}, fakeAudio{})
	missing := SongResult{Error: &ResultError{Code: "not_found", Message: "没有这首歌"}}
	for title, want := range map[string]SongResult{
		"晴天": {Title: "晴天", Version: "Live", Audio: "data:audio/mpeg;base64,aGlnaA=="},
		"长歌": {Title: "长歌", Version: "Live", Audio: "data:audio/mpeg;base64,bG93"},
		"断线": missing, "试听": missing, "没有版权": missing, "没有": missing,
	} {
		s.provide(t.Context(), SongRequest{ID: "song_1", Title: title, ExpiresAt: time.Now().Add(time.Minute)})
		require.Equal(t, want, bot.songs[len(bot.songs)-1], title)
	}
}

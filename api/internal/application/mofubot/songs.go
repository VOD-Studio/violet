package mofubot

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"time"

	"github.com/rs/zerolog/log"

	domainmusic "violet-api/internal/domain/music"
	"violet-api/internal/domain/shared"
)

// maxSong 是接入协议允许的原曲大小。
const maxSong = 20 << 20

// errNoSong 表示展示歌单里有这首歌，但没有完整的音频可以提供。
var errNoSong = errors.New("没有这首歌的完整音频")

// provide 找到有人点的歌并交给 MofuBot，没有时说明原因。
func (s *Service) provide(ctx context.Context, want SongRequest) {
	find, cancel := context.WithDeadline(ctx, want.ExpiresAt)
	defer cancel()
	result, err := s.song(find, want)
	if err != nil {
		result = &SongResult{Error: &ResultError{Code: "not_found", Message: "没有这首歌"}}
		if domain, ok := errors.AsType[*shared.DomainError](err); !ok || domain.Code != shared.CodeNotFound {
			log.Warn().Err(err).Str("title", want.Title).Msg("没能提供点的歌")
		}
	}
	send, stop := context.WithTimeout(ctx, time.Minute)
	defer stop()
	if err := s.client.FinishSong(send, want.ID, *result); err != nil && ctx.Err() == nil {
		log.Warn().Err(err).Str("title", want.Title).Msg("向 MofuBot 提供原曲失败")
	}
}

func (s *Service) song(ctx context.Context, want SongRequest) (*SongResult, error) {
	song, err := s.songs.FindFeatured(ctx, want.Title, want.Artist, want.Version)
	if err != nil {
		return nil, err
	}
	// 音质越好，人声分离得越干净；太大时换标准音质。
	for _, level := range []string{"exhigh", "standard"} {
		var source domainmusic.SongURL
		if source, err = s.songs.SongURL(ctx, song.ID, level); err != nil {
			return nil, err
		}
		if !source.Playable || source.URL == nil || source.Trial {
			return nil, errNoSong
		}
		if source.Size > maxSong {
			err = fmt.Errorf("音频有 %d 字节，超过上限", source.Size)
			continue
		}
		var data []byte
		if data, err = s.audio.FetchAudio(ctx, *source.URL, maxSong); err != nil {
			continue
		}
		title, version := domainmusic.SplitTitle(song.Name)
		mime := "audio/mpeg"
		if source.Format == "flac" {
			mime = "audio/flac"
		}
		return &SongResult{Title: title, Version: version, Audio: "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)}, nil
	}
	return nil, err
}

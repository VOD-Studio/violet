package music

import (
	"context"
	"errors"
	"testing"

	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/music"
	"violet-api/internal/domain/shared"
)

type featuredRepository struct {
	music.Repository
	lists []music.FeaturedPlaylist
}

func (r featuredRepository) ListFeatured(context.Context) ([]music.FeaturedPlaylist, error) {
	return r.lists, nil
}

type trackProvider struct {
	Provider
	tracks map[string][]music.Song
	reads  int
}

func (p *trackProvider) Tracks(_ context.Context, id, _ string, _ shared.PageQuery) (shared.PageResult[music.Song], error) {
	p.reads++
	list := p.tracks[id]
	return shared.PageResult[music.Song]{Items: list, Total: int64(len(list))}, nil
}

func TestFindFeatured(t *testing.T) {
	song := func(id, name, artist string) music.Song {
		return music.Song{ID: id, Name: name, Artists: []music.Artist{{ID: "1", Name: artist}}}
	}
	provider := &trackProvider{tracks: map[string][]music.Song{
		"1": {song("11", "晴天 (Live)", "甲"), song("12", "晴天", "甲"), song("13", "Rainy Day（抖音版）", "Band B")},
		"2": {song("21", "晴天", "乙"), song("12", "晴天", "甲")},
		"3": {song("31", "没有展示的歌", "丙")},
	}}
	list := func(id string, enabled bool) music.FeaturedPlaylist {
		return music.FeaturedPlaylist{Playlist: music.Playlist{ID: id}, Enabled: enabled}
	}
	s := NewService(featuredRepository{lists: []music.FeaturedPlaylist{list("1", true), list("2", true), list("3", false)}}, provider, nil)
	for _, c := range []struct{ title, artist, version, want string }{
		{"晴天", "", "", "12"},
		{"晴天", "", "live", "11"},
		{"晴天（Live）", "", "", "11"},
		{"晴天", "", "粤语版", "12"},
		{"晴天", "乙", "", "21"},
		{"晴天", "丁", "", ""},
		{"rainy  day", "band b", "", "13"},
		{"没有展示的歌", "", "", ""},
		{" ", "", "", ""},
	} {
		got, err := s.FindFeatured(t.Context(), c.title, c.artist, c.version)
		require.Equal(t, c.want, got.ID, "%+v", c)
		if c.want == "" {
			domain, ok := errors.AsType[*shared.DomainError](err)
			require.True(t, ok)
			require.Equal(t, shared.CodeNotFound, domain.Code)
		}
	}
	require.Equal(t, 2, provider.reads, "短时间内只读一次歌单")
	require.NoError(t, s.ensureFeaturedTrack(t.Context(), "21"))
	require.Error(t, s.ensureFeaturedTrack(t.Context(), "31"))
}

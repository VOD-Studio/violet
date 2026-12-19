package github_test

import (
	"context"
	"errors"
	"sync"
	"testing"

	appgithub "violet-api/internal/application/github"
	domaingithub "violet-api/internal/domain/github"
)

type starsProvider struct {
	stubProvider
	mu    sync.Mutex
	calls map[string]int
	stars map[string]int
	token string
}

func (p *starsProvider) GetRepo(_ context.Context, owner, repo, token string) (*domaingithub.RepoData, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	key := owner + "/" + repo
	p.calls[key]++
	p.token = token
	stars, ok := p.stars[key]
	if !ok {
		return nil, errors.New("not found")
	}
	return &domaingithub.RepoData{Name: repo, Stars: stars}, nil
}

func TestReadStarsBatchesGitHubURLs(t *testing.T) {
	provider := &starsProvider{calls: map[string]int{}, stars: map[string]int{"vod-studio/violet": 42, "acme/zero": 0}}
	svc := appgithub.NewService(provider, stubSettings{m: map[string]string{"github_token": "tok"}})

	got := svc.ReadStars(context.Background(), []string{
		"https://github.com/VOD-Studio/violet",
		"https://github.com/vod-studio/violet.git",
		"https://github.com/acme/zero/tree/main",
		"https://github.com/acme/missing",
		"https://gitlab.com/acme/other",
		"",
	})

	if got["https://github.com/VOD-Studio/violet"] != 42 || got["https://github.com/vod-studio/violet.git"] != 42 {
		t.Fatalf("同一仓库的不同写法都应拿到星标: %#v", got)
	}
	if v, ok := got["https://github.com/acme/zero/tree/main"]; !ok || v != 0 {
		t.Fatalf("零颗星要保留，不能当作查不到: %#v", got)
	}
	if _, ok := got["https://github.com/acme/missing"]; ok {
		t.Fatalf("读取失败的仓库不应出现: %#v", got)
	}
	if _, ok := got["https://gitlab.com/acme/other"]; ok {
		t.Fatalf("非 GitHub 地址不应出现: %#v", got)
	}
	if provider.calls["vod-studio/violet"] != 1 {
		t.Fatalf("同一仓库只应读取一次, got %d", provider.calls["vod-studio/violet"])
	}
	if provider.token != "tok" {
		t.Fatalf("应透传站点配置的 token, got %q", provider.token)
	}
}

func TestReadStarsSettingsErrorReturnsEmpty(t *testing.T) {
	provider := &starsProvider{calls: map[string]int{}, stars: map[string]int{"a/b": 1}}
	svc := appgithub.NewService(provider, stubSettings{err: errors.New("db down")})
	if got := svc.ReadStars(context.Background(), []string{"https://github.com/a/b"}); len(got) != 0 {
		t.Fatalf("配置读取失败时应留空, got %#v", got)
	}
}

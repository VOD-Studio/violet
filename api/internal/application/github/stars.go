package github

import (
	"context"
	"net/url"
	"strings"
	"sync"
	"time"
)

const (
	// starsBudget 管理列表等星标的上限；超时的仓库留空，显示为查不到，不拖慢整页。
	starsBudget      = 3 * time.Second
	starsParallelism = 4
)

// ReadStars 按项目填写的 GitHub 地址批量读取星标，返回原地址到星标数的映射。
// 非 GitHub 仓库地址、读取失败或超时的仓库不出现在结果里；单仓库读取由 provider 缓存与合并。
func (s *Service) ReadStars(ctx context.Context, githubURLs []string) map[string]int {
	result := make(map[string]int)
	aliases := make(map[string][]string)
	for _, raw := range githubURLs {
		if key := repoKeyFromURL(raw); key != "" {
			aliases[key] = append(aliases[key], raw)
		}
	}
	if len(aliases) == 0 {
		return result
	}
	settings, err := s.settings.GetAll(ctx)
	if err != nil {
		return result
	}
	token := settings["github_token"]

	waitCtx, cancel := context.WithTimeout(ctx, starsBudget)
	defer cancel()
	var (
		mu    sync.Mutex
		wg    sync.WaitGroup
		slots = make(chan struct{}, starsParallelism)
	)
	for key, raws := range aliases {
		owner, repo, _ := strings.Cut(key, "/")
		wg.Add(1)
		go func() {
			defer wg.Done()
			select {
			case slots <- struct{}{}:
			case <-waitCtx.Done():
				return
			}
			defer func() { <-slots }()
			data, err := s.provider.GetRepo(waitCtx, owner, repo, token)
			if err != nil || data == nil {
				return
			}
			mu.Lock()
			for _, raw := range raws {
				result[raw] = data.Stars
			}
			mu.Unlock()
		}()
	}
	wg.Wait()
	return result
}

// repoKeyFromURL 只接受 github.com 上的 owner/repo 地址，其余返回空串。
func repoKeyFromURL(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") {
		return ""
	}
	host := strings.ToLower(u.Hostname())
	if host != "github.com" && host != "www.github.com" {
		return ""
	}
	parts := strings.Split(strings.Trim(u.Path, "/"), "/")
	if len(parts) < 2 {
		return ""
	}
	owner, repo := parts[0], strings.TrimSuffix(parts[1], ".git")
	if !repoOwnerPattern.MatchString(owner) || !repoNamePattern.MatchString(repo) || repo == "." || repo == ".." {
		return ""
	}
	return strings.ToLower(owner) + "/" + strings.ToLower(repo)
}

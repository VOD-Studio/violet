// Package github 提供 GitHub 数据的基础设施适配器。
//
// 实现 domain/github.GitHubProvider 端口，封装 GitHub GraphQL + REST API 调用。
// token 由 application 层从站点配置注入，adapter 本身无状态。
package github

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"

	domaingithub "violet-api/internal/domain/github"
	domainreleases "violet-api/internal/domain/releases"
)

// Adapter GitHub API 适配器
type Adapter struct {
	client    *http.Client
	repoMu    sync.Mutex
	repos     map[string]repoCacheEntry
	repoGroup singleflight.Group
}

type repoCacheEntry struct {
	data    domaingithub.RepoData
	expires time.Time
}

// NewAdapter 创建 GitHub 适配器
func NewAdapter() *Adapter {
	return &Adapter{client: &http.Client{Timeout: 15 * time.Second}, repos: make(map[string]repoCacheEntry)}
}

// GetContributions 获取贡献日历（GraphQL）
func (a *Adapter) GetContributions(ctx context.Context, username, token string) (*domaingithub.ContributionData, error) {
	if token == "" {
		return &domaingithub.ContributionData{Username: username}, nil
	}
	now := time.Now()
	from := now.AddDate(-1, 0, 0)
	query := `query($username: String!, $from: DateTime!, $to: DateTime!) {
		user(login: $username) {
			contributionsCollection(from: $from, to: $to) {
				contributionCalendar {
					totalContributions
					weeks { contributionDays { date contributionCount color } }
				}
			}
		}
	}`
	payload, _ := json.Marshal(map[string]any{
		"query": query,
		"variables": map[string]string{
			"username": username,
			"from":     from.Format(time.RFC3339),
			"to":       now.Format(time.RFC3339),
		},
	})
	body, err := a.graphql(ctx, token, payload)
	if err != nil {
		return nil, err
	}
	var result struct {
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
		Data struct {
			User struct {
				ContributionsCollection struct {
					ContributionCalendar struct {
						TotalContributions int `json:"totalContributions"`
						Weeks              []struct {
							ContributionDays []struct {
								Date              string `json:"date"`
								ContributionCount int    `json:"contributionCount"`
							} `json:"contributionDays"`
						} `json:"weeks"`
					} `json:"contributionCalendar"`
				} `json:"contributionsCollection"`
			} `json:"user"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &result); err != nil {
		return nil, fmt.Errorf("解析贡献数据失败: %w", err)
	}
	if len(result.Errors) > 0 {
		return nil, fmt.Errorf("GraphQL 错误: %s", result.Errors[0].Message)
	}
	cal := result.Data.User.ContributionsCollection.ContributionCalendar
	days := make([]domaingithub.Contribution, 0)
	for _, week := range cal.Weeks {
		for _, day := range week.ContributionDays {
			days = append(days, domaingithub.Contribution{Date: day.Date, Count: day.ContributionCount})
		}
	}
	return &domaingithub.ContributionData{
		Username: username, TotalContributions: cal.TotalContributions, Contributions: days,
	}, nil
}

// GetRepos 获取仓库列表（优先 GraphQL 置顶仓库，支持个人与组织置顶；无置顶时退回个人热门仓库）
func (a *Adapter) GetRepos(ctx context.Context, username, token string) ([]domaingithub.RepoData, error) {
	if token == "" {
		return nil, nil
	}
	// 优先通过 GraphQL 获取置顶仓库
	pinnedRepos, err := a.fetchPinnedRepos(ctx, username, token)
	if err == nil && len(pinnedRepos) > 0 {
		return pinnedRepos, nil
	}

	// 无置顶时，退回按 Star 排序拉取个人热门仓库
	apiURL := fmt.Sprintf("https://api.github.com/users/%s/repos?sort=stars&per_page=10&type=owner", url.PathEscape(username))
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, apiURL, nil)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("Authorization", "bearer "+token)
	resp, err := a.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("请求 GitHub API 失败: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("GitHub API 返回 %d", resp.StatusCode)
	}
	var repos []struct {
		Name            string  `json:"name"`
		Description     *string `json:"description"`
		Language        *string `json:"language"`
		StargazersCount int     `json:"stargazers_count"`
		ForksCount      int     `json:"forks_count"`
		HTMLURL         string  `json:"html_url"`
		Fork            bool    `json:"fork"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&repos); err != nil {
		return nil, fmt.Errorf("解析仓库数据失败: %w", err)
	}
	var fallback []domaingithub.RepoData
	for _, r := range repos {
		if r.Fork {
			continue
		}
		fallback = append(fallback, repoToDomain(r.Name, r.Description, r.Language, r.StargazersCount, r.ForksCount, r.HTMLURL, r.Fork, false))
		if len(fallback) >= 6 {
			break
		}
	}
	return fallback, nil
}

// GetRepo 只读取公开仓库；固定主机且禁止重定向，不跟随用户给出的 URL。
func (a *Adapter) GetRepo(ctx context.Context, owner, repo, token string) (*domaingithub.RepoData, error) {
	key := owner + "/" + repo
	result := a.repoGroup.DoChan(key, func() (any, error) {
		a.repoMu.Lock()
		cached, ok := a.repos[key]
		a.repoMu.Unlock()
		if ok && time.Now().Before(cached.expires) {
			return cached.data, nil
		}
		workCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
		defer cancel()
		req, err := http.NewRequestWithContext(workCtx, http.MethodGet, "https://api.github.com/repos/"+url.PathEscape(owner)+"/"+url.PathEscape(repo), nil)
		if err != nil {
			return nil, domaingithub.ErrGitHubAPI
		}
		req.Header.Set("Accept", "application/vnd.github+json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		client := *a.client
		client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
		resp, err := client.Do(req)
		if err != nil {
			return nil, domaingithub.ErrGitHubAPI
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return nil, domaingithub.ErrGitHubAPI
		}
		var source struct {
			Name        string  `json:"name"`
			Description *string `json:"description"`
			Language    *string `json:"language"`
			Stars       int     `json:"stargazers_count"`
			Forks       int     `json:"forks_count"`
			Private     bool    `json:"private"`
		}
		if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&source); err != nil || source.Private || source.Name == "" {
			return nil, domaingithub.ErrGitHubAPI
		}
		data := repoToDomain(source.Name, source.Description, source.Language, source.Stars, source.Forks, "https://github.com/"+key, false, false)
		a.repoMu.Lock()
		if len(a.repos) >= 256 {
			clear(a.repos)
		}
		a.repos[key] = repoCacheEntry{data: data, expires: time.Now().Add(5 * time.Minute)}
		a.repoMu.Unlock()
		return data, nil
	})
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case value := <-result:
		if value.Err != nil {
			return nil, value.Err
		}
		data := value.Val.(domaingithub.RepoData)
		return &data, nil
	}
}

func repoToDomain(name string, desc, lang *string, stars, forks int, url string, isFork, pinned bool) domaingithub.RepoData {
	dto := domaingithub.RepoData{Name: name, Stars: stars, Forks: forks, URL: url, Pinned: pinned}
	if desc != nil {
		dto.Description = *desc
	}
	if lang != nil {
		dto.Language = *lang
	}
	return dto
}

func (a *Adapter) fetchPinnedRepos(ctx context.Context, username, token string) ([]domaingithub.RepoData, error) {
	query := `query($username: String!) {
		user(login: $username) {
			pinnedItems(first: 6, types: [REPOSITORY]) {
				nodes {
					... on Repository {
						name
						description
						url
						stargazerCount
						forkCount
						primaryLanguage {
							name
						}
					}
				}
			}
		}
	}`
	payload, _ := json.Marshal(map[string]any{
		"query": query, "variables": map[string]string{"username": username},
	})
	body, err := a.graphql(ctx, token, payload)
	if err != nil {
		return nil, err
	}
	var result struct {
		Data struct {
			User struct {
				PinnedItems struct {
					Nodes []struct {
						Name            string  `json:"name"`
						Description     *string `json:"description"`
						URL             string  `json:"url"`
						StargazerCount  int     `json:"stargazerCount"`
						ForkCount       int     `json:"forkCount"`
						PrimaryLanguage *struct {
							Name string `json:"name"`
						} `json:"primaryLanguage"`
					} `json:"nodes"`
				} `json:"pinnedItems"`
			} `json:"user"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &result); err != nil {
		return nil, err
	}
	nodes := result.Data.User.PinnedItems.Nodes
	if len(nodes) == 0 {
		return nil, nil
	}
	repos := make([]domaingithub.RepoData, 0, len(nodes))
	for _, n := range nodes {
		var desc, lang string
		if n.Description != nil {
			desc = *n.Description
		}
		if n.PrimaryLanguage != nil {
			lang = n.PrimaryLanguage.Name
		}
		repos = append(repos, domaingithub.RepoData{
			Name:        n.Name,
			Description: desc,
			URL:         n.URL,
			Language:    lang,
			Stars:       n.StargazerCount,
			Forks:       n.ForkCount,
			Pinned:      true,
		})
	}
	return repos, nil
}

func (a *Adapter) graphql(ctx context.Context, token string, payload []byte) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.github.com/graphql", bytes.NewReader(payload))
	if err != nil {
		return nil, fmt.Errorf("创建请求失败: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "bearer "+token)
	resp, err := a.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("请求 GitHub API 失败: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("读取响应失败: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("GitHub API 返回 %d: %s", resp.StatusCode, string(body))
	}
	return body, nil
}

// ListReleases 获取仓库的 releases 列表（REST API）
//
// 实现 domain/releases.Provider 端口。无 token 时返回空（避免未鉴权 60/h 限流）。
func (a *Adapter) ListReleases(ctx context.Context, owner, repo, token string) ([]domainreleases.Release, error) {
	if token == "" {
		return nil, fmt.Errorf("缺少 GitHub token")
	}
	apiURL := fmt.Sprintf("https://api.github.com/repos/%s/%s/releases?per_page=30",
		url.PathEscape(owner), url.PathEscape(repo))
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, apiURL, nil)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("Authorization", "bearer "+token)
	resp, err := a.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("请求 GitHub Releases 失败: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("GitHub Releases API 返回 %d", resp.StatusCode)
	}
	var raws []struct {
		TagName     string `json:"tag_name"`
		Name        string `json:"name"`
		PublishedAt string `json:"published_at"`
		Body        string `json:"body"`
		HTMLURL     string `json:"html_url"`
		Prerelease  bool   `json:"prerelease"`
		Draft       bool   `json:"draft"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&raws); err != nil {
		return nil, fmt.Errorf("解析 releases 数据失败: %w", err)
	}
	out := make([]domainreleases.Release, 0, len(raws))
	for _, r := range raws {
		if r.Draft || r.Prerelease {
			continue
		}
		out = append(out, domainreleases.Release{
			TagName:     r.TagName,
			Name:        r.Name,
			PublishedAt: r.PublishedAt,
			Body:        r.Body,
			HTMLURL:     r.HTMLURL,
		})
	}
	return out, nil
}

var _ domaingithub.GitHubProvider = (*Adapter)(nil)
var _ domainreleases.Provider = (*Adapter)(nil)

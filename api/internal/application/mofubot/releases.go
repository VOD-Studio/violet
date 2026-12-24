package mofubot

import (
	"context"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// 接入协议的上限。
const (
	maxReleases       = 20
	maxReleaseChanges = 200
	maxReleaseChange  = 500
	maxReleaseTitle   = 50
)

var (
	// issueReference 匹配“, closes [#1](…) [#2](…)”和“([#1](…))”，提交编号已由更新日志接口去掉。
	issueReference = regexp.MustCompile(`(?i)[,，]?\s*(?:closes\s+)?[(（]?(?:\s*\[#\d+\]\([^)]*\))+\s*[)）]?`)
	markdownLink   = regexp.MustCompile(`\[([^\]]*)\]\([^)]*\)`)
	releaseScope   = regexp.MustCompile(`^\*\*[^*]+\*\*[:：]?\s*`)
)

// releases 返回已经上线的版本，最新的在前。发布页会先于部署出现，正在运行的版本之后的都不算。
func (s *Service) releases(ctx context.Context) ([]Release, error) {
	var data struct {
		Releases []struct {
			Tag         string    `json:"tag"`
			PublishedAt time.Time `json:"published_at"`
			Categories  []struct {
				Label string   `json:"label"`
				Items []string `json:"items"`
			} `json:"categories"`
		} `json:"releases"`
	}
	if _, _, err := s.get(ctx, "/releases", nil, &data); err != nil {
		return nil, err
	}
	list := data.Releases
	// 列表里没有正在运行的版本时，它是别的项目的更新日志，或这是开发环境，全部保留。
	for i, r := range list {
		if strings.TrimPrefix(r.Tag, "v") == s.cfg.Version {
			list = list[i:]
			break
		}
	}
	var out []Release
	for _, r := range list {
		release := Release{Version: strings.TrimPrefix(r.Tag, "v"), PublishedAt: r.PublishedAt, URL: "/changelog"}
		left := maxReleaseChanges
		for _, c := range r.Categories {
			section := ReleaseSection{Title: cut(c.Label, maxReleaseTitle)}
			for _, item := range c.Items {
				if text := cut(plainChange(item), maxReleaseChange); text != "" && left > 0 && !slices.Contains(section.Changes, text) {
					section.Changes = append(section.Changes, text)
					left--
				}
			}
			if len(section.Changes) > 0 {
				release.Sections = append(release.Sections, section)
			}
		}
		if len(release.Sections) > 0 && release.Version != "" && len(release.Version) <= 50 && !release.PublishedAt.IsZero() {
			out = append(out, release)
		}
		if len(out) == maxReleases {
			break
		}
	}
	return out, nil
}

// plainChange 去掉模块前缀、议题引用和 Markdown 标记，只留给读者看的文字。
func plainChange(item string) string {
	item = issueReference.ReplaceAllString(item, "")
	item = markdownLink.ReplaceAllString(item, "$1")
	item = releaseScope.ReplaceAllString(item, "")
	return strings.TrimSpace(strings.NewReplacer("**", "", "`", "").Replace(item))
}

func cut(text string, limit int) string {
	if utf8.RuneCountInString(text) <= limit {
		return text
	}
	return string([]rune(text)[:limit-1]) + "…"
}

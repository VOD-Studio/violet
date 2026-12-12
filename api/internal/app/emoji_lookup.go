package app

import (
	"strings"

	appshared "violet-api/internal/application/shared"
	domainemoji "violet-api/internal/domain/emoji"
)

const defaultEmojiURLPrefix = "/emoji-defaults/"

type resolvedSystemEmoji struct {
	URL        string
	GifURL     string
	Size       int
	Combinable bool
}

// resolveSystemEmojis 按分组排序优先级（先出现优先）解析系统表情，
// 并为内置默认表情（/emoji-defaults/）的未冲突 alias 提供历史短名兼容。
func resolveSystemEmojis(groups []*domainemoji.EmojiGroup, systemNames map[string]bool) map[string]resolvedSystemEmoji {
	result := make(map[string]resolvedSystemEmoji, len(systemNames))
	claimed := make(map[string]bool)
	for _, g := range groups {
		for _, e := range g.Emojis() {
			token := appshared.EmojiToken(e.Name())
			for _, key := range []string{e.Name(), token} {
				if key == "" {
					continue
				}
				if claimed[key] {
					continue
				}
				claimed[key] = true
				if systemNames[key] {
					result[key] = resolvedSystemEmoji{
						URL:        e.URL(),
						GifURL:     e.GifURL(),
						Size:       int(e.Meta().Size()),
						Combinable: e.Meta().IsCombinableInGroup(g.Meta()),
					}
				}
			}
		}
	}
	for _, g := range groups {
		for _, e := range g.Emojis() {
			if !strings.HasPrefix(e.URL(), defaultEmojiURLPrefix) {
				continue
			}
			alias := strings.TrimSpace(e.Meta().Alias())
			if alias == "" {
				continue
			}
			legacy := appshared.EmojiToken(alias)
			if legacy == "" || claimed[legacy] || !systemNames[legacy] {
				continue
			}
			claimed[legacy] = true
			result[legacy] = resolvedSystemEmoji{
				URL:        e.URL(),
				GifURL:     e.GifURL(),
				Size:       int(e.Meta().Size()),
				Combinable: e.Meta().IsCombinableInGroup(g.Meta()),
			}
		}
	}
	return result
}

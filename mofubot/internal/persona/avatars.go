package persona

import (
	"embed"
	"encoding/base64"
	"strings"
	"sync"
)

//go:embed avatars/*.webp
var avatarFiles embed.FS

var (
	avatarOnce sync.Once
	avatarData map[string]string
)

// builtinAvatar 返回内置人设的 WebP data URL 头像。
func builtinAvatar(name string) string {
	avatarOnce.Do(func() {
		entries, err := avatarFiles.ReadDir("avatars")
		if err != nil {
			panic(err)
		}
		avatarData = make(map[string]string, len(entries))
		for _, entry := range entries {
			if entry.IsDir() {
				continue
			}
			raw, err := avatarFiles.ReadFile("avatars/" + entry.Name())
			if err != nil {
				panic(err)
			}
			key := strings.TrimSuffix(entry.Name(), ".webp")
			avatarData[key] = "data:image/webp;base64," + base64.StdEncoding.EncodeToString(raw)
		}
	})
	return avatarData[name]
}

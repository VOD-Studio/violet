package persona

import (
	"strings"
	"testing"
)

func TestBuiltinAvatars(t *testing.T) {
	all := append([]Persona{Default()}, Presets()...)
	seen := map[string]bool{}
	for _, p := range all {
		if !strings.HasPrefix(p.Avatar, "data:image/webp;base64,") {
			t.Errorf("内置人设 %s 缺少 WebP 头像", p.ID)
		}
		if err := p.Validate(); err != nil {
			t.Errorf("内置人设 %s 校验失败：%v", p.ID, err)
		}
		key := strings.TrimPrefix(p.ID, presetPrefix)
		seen[key] = true
	}
	entries, err := avatarFiles.ReadDir("avatars")
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		key := strings.TrimSuffix(entry.Name(), ".webp")
		if !seen[key] {
			t.Errorf("多余的内置头像文件：%s", entry.Name())
		}
	}
}

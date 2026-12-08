package upload

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestExtractAndNormalizeURLs_ManagedAndQueryStripping(t *testing.T) {
	md := `
![封面](/uploads/post/2026/05/01/cover.webp?crop=0,0,100,100#top)
<img src="/uploads/material/image/2026/05/01/photo_thumb.webp?v=2026" />
普通链接 [附件](/uploads/material/file/2026/05/01/manual.pdf)
重复引用 ![封面](/uploads/post/2026/05/01/cover.webp)
`
	res := ExtractAndNormalizeURLs("/uploads/", []string{"/uploads/avatar/2026/05/01/a.png?v=1"}, []string{md})
	assert.ElementsMatch(t, []string{
		"/uploads/avatar/2026/05/01/a.png",
		"/uploads/post/2026/05/01/cover.webp",
		"/uploads/material/image/2026/05/01/photo_thumb.webp",
		"/uploads/material/file/2026/05/01/manual.pdf",
	}, res.ManagedPaths)
	assert.Empty(t, res.UnresolvedURLs)
}

func TestExtractAndNormalizeURLs_BypassAndExternalAndAbsoluteUpload(t *testing.T) {
	md := `
![系统表情](/uploads/emojis/bilibili/smile.png)
![外站推文缓存](/uploads/external-tweets/123/1/img.jpg)
![链接预览封面](/uploads/link-previews/abc123/cover.webp)
![纯外链](https://images.unsplash.com/photo-123.jpg)
![外链形式本站路径](https://blog.example.com/uploads/post/2026/05/01/fog-lake.webp?w=800)
![非法穿越](/uploads/post/../../etc/passwd)
`
	res := ExtractAndNormalizeURLs("/uploads/", nil, []string{md})
	assert.Empty(t, res.ManagedPaths)
	require.Len(t, res.UnresolvedURLs, 2)

	byRaw := make(map[string]UnresolvedURLCandidate, len(res.UnresolvedURLs))
	for _, u := range res.UnresolvedURLs {
		byRaw[u.RawURL] = u
	}
	abs, ok := byRaw["https://blog.example.com/uploads/post/2026/05/01/fog-lake.webp?w=800"]
	require.True(t, ok)
	assert.Equal(t, "/uploads/post/2026/05/01/fog-lake.webp", abs.SuffixPath)
	assert.Contains(t, abs.Reason, "外链形式")

	trav, ok := byRaw["/uploads/post/../../etc/passwd"]
	require.True(t, ok)
	assert.Contains(t, trav.Reason, "非法")
}

func TestExtractStringsFromJSON(t *testing.T) {
	raw := []byte(`{"sections":[{"id":"hero","params":{"avatar":"/uploads/avatar/2026/01/01/me.webp","tags":["go","rust"]}}]}`)
	strs := ExtractStringsFromJSON(raw)
	assert.Contains(t, strs, "/uploads/avatar/2026/01/01/me.webp")
	assert.Contains(t, strs, "hero")
}

func TestExtractAndNormalizeURLs_CustomPrefix(t *testing.T) {
	txt := "纯文本路径 /assets/site/logo.webp 与 ![配图](/assets/post/2026/a.webp?w=600) 及 https://cdn.example.com/assets/post/2026/ext.webp"
	res := ExtractAndNormalizeURLs("/assets", nil, []string{txt})
	assert.ElementsMatch(t, []string{
		"/assets/site/logo.webp",
		"/assets/post/2026/a.webp",
	}, res.ManagedPaths)
	require.Len(t, res.UnresolvedURLs, 1)
	assert.Equal(t, "/assets/post/2026/ext.webp", res.UnresolvedURLs[0].SuffixPath)
}

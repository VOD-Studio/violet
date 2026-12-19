package note

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
)

func TestPostDraft_PlainNoteKeepsBodyAndTags(t *testing.T) {
	n, err := NewNote(shared.NewID(), shared.NewID(), "Redis 取整", "正文第一段\n\n第二段\n", "", []string{"redis", "ops"}, nil)
	require.NoError(t, err)
	d := n.PostDraft(time.UTC)
	assert.Equal(t, "Redis 取整", d.Title)
	assert.Equal(t, "正文第一段\n\n第二段\n", d.ContentMD)
	assert.Equal(t, []string{"redis", "ops"}, d.Tags)
	d.Tags[0] = "改动"
	assert.Equal(t, "redis", n.Tags()[0], "返回的标签是副本")
}

func TestPostDraft_PitfallSectionsInFixedOrder(t *testing.T) {
	journal := &Journal{Type: TypePitfall, Pitfall: &Pitfall{
		Symptom: "输出被截断",
		Remedy:  "改用 printf",
		Code:    "echo ```x```\n",
	}}
	n, err := NewNote(shared.NewID(), shared.NewID(), "", "## 背景\n脚本排障", "", nil, journal)
	require.NoError(t, err)
	d := n.PostDraft(time.UTC)
	assert.Equal(t, "背景", d.Title, "无标题时取正文首行并去掉 Markdown 标记")
	want := "## 背景\n脚本排障\n\n## 现象\n\n输出被截断\n\n## 修法\n\n改用 printf\n\n## 代码\n\n````\necho ```x```\n````\n"
	assert.Equal(t, want, d.ContentMD, "空的根因不出小节，围栏比代码里的反引号多一个")
}

func TestPostDraft_TitleFallbacks(t *testing.T) {
	long := ""
	for range 70 {
		long += "字"
	}
	n, err := NewNote(shared.NewID(), shared.NewID(), "", "```go\nx\n```\n"+long, "", nil, nil)
	require.NoError(t, err)
	assert.Equal(t, []rune(long)[:60], []rune(n.PostDraft(time.UTC).Title)[:60])
	assert.True(t, len([]rune(n.PostDraft(time.UTC).Title)) == 61, "截断后带省略号")

	created := time.Date(2026, 12, 18, 20, 0, 0, 0, time.UTC)
	only := Reconstruct(shared.NewID(), shared.NewID(), "", "```\n```", "", StatusDraft, nil, created, created, nil, Journal{Type: TypeUnclassified})
	shanghai := time.FixedZone("Asia/Shanghai", 8*3600)
	assert.Equal(t, "手记 2026-12-19", only.PostDraft(shanghai).Title, "按站点时区取日期")
}

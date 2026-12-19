package note

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"violet-api/internal/domain/shared"
)

// PostDraftLink 手记与其转出文章的关系，带文章当前状态供后台跳转与提示。
type PostDraftLink struct {
	// PostID 转出的文章
	PostID shared.ID
	// Title 文章当前标题
	Title string
	// Status 文章当前状态：draft / scheduled / published / archived
	Status string
	// Trashed 文章是否在回收站
	Trashed bool
}

// PostDraftLinkRepository 维护手记与转出文章的一对一关系。
type PostDraftLinkRepository interface {
	// FindByNote 返回手记转出的文章；从未转出时返回 nil, nil。回收站里的文章也会返回。
	FindByNote(ctx context.Context, noteID shared.ID) (*PostDraftLink, error)
	// Link 记录关系；该手记已有关系时返回 ErrPostDraftLinked。
	Link(ctx context.Context, noteID, postID shared.ID) error
}

// ErrPostDraftLinked 该手记已转出过文章。
var ErrPostDraftLinked = shared.Conflict("这条手记已转出过文章")

// 转出标题上限与文章标题列宽一致的保守值；正文首行过长时截断。
const postDraftTitleRunes = 60

// PostDraft 由手记生成的文章草稿内容。
type PostDraft struct {
	// Title 手记标题；无标题时取正文首行，再退回到「手记 日期」
	Title string
	// ContentMD 手记正文；踩坑手记在后面按现象、根因、修法、代码追加固定小节
	ContentMD string
	// Tags 原样带过去的标签名
	Tags []string
}

// PostDraft 生成转为文章草稿时使用的标题、正文与标签。
func (n *Note) PostDraft(loc *time.Location) PostDraft {
	body := strings.TrimRight(n.contentMD, " \t\n")
	if p := n.journal.Pitfall; n.journal.Type == TypePitfall && p != nil {
		var b strings.Builder
		b.WriteString(body)
		section := func(heading, text string) {
			text = strings.TrimSpace(text)
			if text == "" {
				return
			}
			fmt.Fprintf(&b, "\n\n## %s\n\n%s", heading, text)
		}
		section("现象", p.Symptom)
		section("根因", p.Cause)
		section("修法", p.Remedy)
		if strings.TrimSpace(p.Code) != "" {
			fence := codeFence(p.Code)
			fmt.Fprintf(&b, "\n\n## 代码\n\n%s\n%s\n%s", fence, strings.TrimRight(p.Code, "\n"), fence)
		}
		body = strings.TrimLeft(b.String(), "\n")
	}
	tags := make([]string, len(n.tags))
	copy(tags, n.tags)
	return PostDraft{Title: n.postDraftTitle(loc), ContentMD: body + "\n", Tags: tags}
}

func (n *Note) postDraftTitle(loc *time.Location) string {
	if title := strings.TrimSpace(n.title); title != "" {
		return title
	}
	inFence := false
	for _, raw := range strings.Split(n.contentMD, "\n") {
		trimmed := strings.TrimSpace(raw)
		if strings.HasPrefix(trimmed, "```") || strings.HasPrefix(trimmed, "~~~") {
			inFence = !inFence
			continue
		}
		line := strings.TrimSpace(strings.TrimLeft(trimmed, "#>-*+ \t"))
		if inFence || line == "" {
			continue
		}
		if utf8.RuneCountInString(line) > postDraftTitleRunes {
			line = string([]rune(line)[:postDraftTitleRunes]) + "…"
		}
		return line
	}
	if loc == nil {
		loc = time.UTC
	}
	return "手记 " + n.createdAt.In(loc).Format("2006-01-02")
}

// codeFence 返回比代码中最长连续反引号多一个的围栏，保证代码原样落在代码块里。
func codeFence(code string) string {
	longest, run := 0, 0
	for _, r := range code {
		if r == '`' {
			run++
			longest = max(longest, run)
		} else {
			run = 0
		}
	}
	return strings.Repeat("`", max(3, longest+1))
}

package chat

import (
	"slices"
	"strings"
	"time"
)

const (
	maxBotChoices   = 6
	maxBotPicks     = 8
	maxBotCompare   = 8
	maxBotPlan      = 20
	maxBotFiles     = 20
	maxBotDiff      = 8000
	maxBotReason    = 500
	maxBotReference = 200
)

// BotReplyDetails 是一条回复除正文和过程以外的内容，都来自 MofuBot，不可信，只作为文字显示。
type BotReplyDetails struct {
	// Reference 是 MofuBot 对这条发言的编号，停下和表态时使用，不发给网页。
	Reference string `json:"reference,omitempty"`
	// Model 用的模型，MofuBot 的管理员决定给不给看。
	Model string `json:"model,omitempty"`
	// Tokens 用了多少 token。
	Tokens int64 `json:"tokens,omitempty"`
	// DurationMS 从开始想到写完一共用了多久。
	DurationMS int64 `json:"duration_ms,omitempty"`
	// StoppedByUser 表示是有人让它停下的，与出错区分。
	StoppedByUser bool `json:"stopped_by_user,omitempty"`
	// Problem 没有写完的原因。
	Problem string `json:"problem,omitempty"`
	// Choices 是反问时给出的现成答案，问题写在正文里。
	Choices []BotChoice `json:"choices,omitempty"`
	// Approval 是正在等人同意的一件事，有了决定或回复结束后为空。
	Approval *BotApproval `json:"approval,omitempty"`
	// Picks 是推荐的几样东西，开场白写在正文里。
	Picks *BotPicks `json:"picks,omitempty"`
}

// BotChoice 是反问时可以直接选的一个答案。
type BotChoice struct {
	Title  string `json:"title"`
	Detail string `json:"detail,omitempty"`
}

// BotApproval 是要提出要求的人同意才会做的一件事。
type BotApproval struct {
	ID string `json:"id"`
	// Title 要做什么。
	Title string `json:"title"`
	// Detail 会碰到什么、有什么影响。
	Detail string `json:"detail,omitempty"`
	// Command 将要执行的命令原文。
	Command string `json:"command,omitempty"`
	// ExpiresAt 过了这个时间按不同意处理。
	ExpiresAt time.Time `json:"expires_at"`
}

// BotPicks 是一次推荐。
type BotPicks struct {
	// Compare 是可以放在一起比的几项的名称，与 BotPick.Values 一一对应；为空表示不能比。
	Compare []string  `json:"compare,omitempty"`
	Items   []BotPick `json:"items"`
}

// BotPickKinds 是推荐的种类，决定显示成什么样子，不认识的按 thing 显示。
var BotPickKinds = []string{"place", "song", "video", "page", "thing"}

// BotPick 是推荐的一样东西。
type BotPick struct {
	Kind  string `json:"kind"`
	Title string `json:"title"`
	// Note 一行补充，例如时长、价格。
	Note string `json:"note,omitempty"`
	// Reason 为什么挑它。
	Reason string `json:"reason,omitempty"`
	URL    string `json:"url,omitempty"`
	// Values 与 BotPicks.Compare 一一对应。
	Values []string `json:"values,omitempty"`
}

// BotPlanItem 是计划里的一项。
type BotPlanItem struct {
	Title string `json:"title"`
	// Status 为空表示还没开始。
	Status BotToolCallStatus `json:"status,omitempty"`
}

// BotFileChange 是一步里改动的一个文件。
type BotFileChange struct {
	Path    string `json:"path"`
	Added   int    `json:"added"`
	Removed int    `json:"removed"`
	// Diff 每行以 +、- 或空格开头，过长时截断。
	Diff string `json:"diff,omitempty"`
}

// clip 截断过长的内容并去掉不完整的项，settled 表示回复已经结束。
func (d BotReplyDetails) clip(settled bool) BotReplyDetails {
	d.Reference = clipRunes(d.Reference, maxBotReference)
	d.Model, d.Problem, d.Tokens = clipRunes(d.Model, maxBotStepLabel), clipRunes(d.Problem, maxBotReason), max(d.Tokens, 0)
	d.DurationMS = max(d.DurationMS, 0)
	choices := slices.Clone(d.Choices[:min(len(d.Choices), maxBotChoices)])
	for i, c := range choices {
		choices[i] = BotChoice{Title: clipRunes(strings.TrimSpace(c.Title), maxBotStepLabel), Detail: clipRunes(c.Detail, maxBotStepLabel)}
	}
	d.Choices = slices.DeleteFunc(choices, func(c BotChoice) bool { return c.Title == "" })
	if settled || d.Approval == nil || d.Approval.ID == "" {
		d.Approval = nil
	} else {
		a := *d.Approval
		a.ID, a.Title = clipRunes(a.ID, maxBotReference), clipRunes(a.Title, maxBotStepLabel)
		a.Detail, a.Command = clipRunes(a.Detail, maxBotReason), clipRunes(a.Command, maxBotStepText)
		d.Approval = &a
	}
	d.Picks = d.Picks.clip()
	return d
}

func (p *BotPicks) clip() *BotPicks {
	if p == nil {
		return nil
	}
	out := BotPicks{Compare: clipLabels(p.Compare, maxBotCompare)}
	for _, item := range p.Items {
		item.Title = clipRunes(strings.TrimSpace(item.Title), maxBotStepLabel)
		if item.Title == "" || len(out.Items) == maxBotPicks {
			continue
		}
		if !slices.Contains(BotPickKinds, item.Kind) {
			item.Kind = "thing"
		}
		if !webAddress(item.URL) {
			item.URL = ""
		}
		item.Note, item.Reason = clipRunes(item.Note, maxBotStepLabel), clipRunes(item.Reason, maxBotReason)
		// 项数对不上时补空，否则后面几项会错位。
		item.Values = clipLabels(append(slices.Clone(item.Values), make([]string, len(out.Compare))...), len(out.Compare))
		out.Items = append(out.Items, item)
	}
	if len(out.Items) == 0 {
		return nil
	}
	return &out
}

func clipLabels(labels []string, limit int) []string {
	if limit = min(limit, len(labels)); limit == 0 {
		return nil
	}
	out := make([]string, limit)
	for i := range out {
		out[i] = clipRunes(labels[i], maxBotStepLabel)
	}
	return out
}

func clipBotPlan(plan []BotPlanItem) []BotPlanItem {
	plan = slices.Clone(plan[:min(len(plan), maxBotPlan)])
	for i := range plan {
		plan[i].Title = clipRunes(plan[i].Title, maxBotStepLabel)
	}
	return plan
}

func clipBotFiles(files []BotFileChange) []BotFileChange {
	files = slices.Clone(files[:min(len(files), maxBotFiles)])
	for i := range files {
		f := &files[i]
		f.Path, f.Diff = clipRunes(f.Path, maxBotReason), clipRunes(f.Diff, maxBotDiff)
		f.Added, f.Removed = max(f.Added, 0), max(f.Removed, 0)
	}
	return files
}

// webAddress 只接受长度合理的网页地址，数据库存不了 NUL。
func webAddress(url string) bool {
	return len(url) <= 2000 && !strings.Contains(url, "\x00") && (strings.HasPrefix(url, "https://") || strings.HasPrefix(url, "http://"))
}

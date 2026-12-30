package chat

import (
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"violet-api/internal/domain/shared"
)

const (
	maxPollQuestionRunes = 300
	maxPollOptionRunes   = 100
	maxPollOptions       = 10
	// PollContentPrefix 投票消息正文的开头，读取时凭它判断要不要查投票。
	PollContentPrefix = "[投票] "
)

// PollOption 投票的一个选项。
type PollOption struct {
	// ID 选项编号，在一个投票内唯一。
	ID string `json:"id"`
	// Text 选项文字。
	Text string `json:"text"`
}

// Poll 本站计票的投票，随一条文本消息发出。跨站房间的投票由持有站点计票，不在这里。
type Poll struct {
	// Question 问题。
	Question string
	// Options 选项，2 至 10 个。
	Options []PollOption
	// MultiSelect 是否能选多个。
	MultiSelect bool
	// ClosedAt 结束时间；nil 表示还在投。
	ClosedAt *time.Time
	// Votes 投票记录，先投的在前。
	Votes []PollVote
}

// PollVote 一个人当前的选择。
type PollVote struct {
	// UserID 投票的人。
	UserID shared.ID
	// OptionIDs 选中的选项，不为空。
	OptionIDs []string
}

// NewPoll 核对问题与选项，生成还没有人投的投票。
func NewPoll(question string, options []string, multiSelect bool) (*Poll, error) {
	question = strings.TrimSpace(question)
	if question == "" || utf8.RuneCountInString(question) > maxPollQuestionRunes {
		return nil, shared.BadRequest("问题要有 1 至 300 个字")
	}
	if len(options) < 2 || len(options) > maxPollOptions {
		return nil, shared.BadRequest("选项要有 2 至 10 个")
	}
	poll := &Poll{Question: question, MultiSelect: multiSelect}
	for index, text := range options {
		text = strings.TrimSpace(text)
		if text == "" || utf8.RuneCountInString(text) > maxPollOptionRunes {
			return nil, shared.BadRequest("每个选项要有 1 至 100 个字")
		}
		poll.Options = append(poll.Options, PollOption{ID: strconv.Itoa(index + 1), Text: text})
	}
	return poll, nil
}

// CheckChoice 核对一次选择；空的表示收回自己的票。
func (p *Poll) CheckChoice(optionIDs []string) error {
	if p.ClosedAt != nil {
		return shared.Conflict("投票已经结束")
	}
	if !p.MultiSelect && len(optionIDs) > 1 {
		return shared.BadRequest("这个投票只能选一项")
	}
	left := make(map[string]bool, len(p.Options))
	for _, option := range p.Options {
		left[option.ID] = true
	}
	for _, id := range optionIDs {
		if !left[id] {
			return shared.BadRequest("没有这个选项")
		}
		delete(left, id)
	}
	return nil
}

// NewPollMessage 创建带投票的消息；正文写成文字，供通知和引用显示。
func NewPollMessage(conversationID, senderID shared.ID, poll *Poll, idempotencyKey string, now time.Time) (*Message, error) {
	if err := validateIdempotencyKey(idempotencyKey); err != nil {
		return nil, err
	}
	message := newMessage(conversationID, senderID, MessageText, PollContentPrefix+poll.Question, nil, nil, nil, idempotencyKey, now)
	message.poll = poll
	return message, nil
}

// Poll 返回随新消息一起保存的投票；读取已有消息时为 nil，用仓储的 FindPoll。
func (m *Message) Poll() *Poll { return m.poll }

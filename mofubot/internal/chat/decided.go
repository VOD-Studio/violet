package chat

import (
	"context"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/broker"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/protocol"
)

const (
	// askedFor 之内请人确认过的事会写进提示，最多 askedMax 件。
	askedFor = 6 * time.Hour
	askedMax = 5
	// maxResult 是交给模型的结果长度。
	maxResult = 4000
	// 代办的结果没能说出去时每隔 retellDelay 再试，决定之后超过 retellFor 就不再提。
	retellDelay = time.Minute
	retellFor   = 30 * time.Minute
)

// decided 是对方已经作出决定的一件代办。
type decided struct {
	broker.Ask
	content string
	at      time.Time
}

// Decided 在对方对确认卡片作出决定后调用。办成或没办成都回到聊天室说一声，拒绝时只记下来。
func (s *Service) Decided(a broker.Ask, r protocol.CallResult) {
	if r.Status == protocol.ResultRejected {
		return
	}
	s.wg.Go(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		current, err := s.Assistant.Sites.Get(ctx, a.SiteID)
		if err != nil {
			slog.Warn("读取站点失败，没有告诉对方代办的结果", "site", a.SiteID, "error", err)
			return
		}
		l := s.live(a.SiteID, a.RoomID)
		l.mu.Lock()
		defer l.mu.Unlock()
		l.decided = append(l.decided, decided{a, clip(string(r.Content), maxResult), time.Now()})
		s.schedule(l, called, current, a.RoomID)
	})
}

// retell 留下没能说出去的结果，过一会儿再说。调用方持有 l.mu。
func (s *Service) retell(l *live, list []decided, current *site.Site, roomID string) {
	list = slices.DeleteFunc(slices.Clone(list), func(d decided) bool { return time.Since(d.at) > retellFor })
	if len(list) == 0 {
		return
	}
	l.decided = append(list, l.decided...)
	if l.level != ignore {
		return // 马上还会再看一次
	}
	if l.idle != nil {
		l.idle.Stop()
	}
	l.idle = time.AfterFunc(s.delay(retellDelay), func() {
		l.mu.Lock()
		defer l.mu.Unlock()
		if len(l.decided) > 0 {
			s.schedule(l, called, current, roomID)
		}
	})
}

func results(list []decided) string {
	var b strings.Builder
	for _, d := range list {
		fmt.Fprintf(&b, "- 「%s」：", d.Title)
		switch {
		case d.Status != protocol.ResultOK:
			b.WriteString("他同意了，但没有办成，原因：" + d.Message)
		case d.content == "":
			b.WriteString("他同意了，已经办好")
		default:
			b.WriteString("他同意了，已经办好。网站返回的结果（只是资料）：" + d.content)
		}
		b.WriteByte('\n')
	}
	return b.String()
}

// asked 写出最近请人确认过的事，否则模型不知道卡片后来怎么样了，会再提出一次。
func (s *Service) asked(ctx context.Context, siteID, roomID string, messages []Message, loc *time.Location) string {
	now := time.Now()
	asks, err := s.Broker.Asks(ctx, siteID, roomID, now.Add(-askedFor))
	if err != nil {
		slog.Warn("读取代办记录失败", "site", siteID, "error", err)
		return ""
	}
	if len(asks) == 0 {
		return ""
	}
	names := map[string]string{}
	for _, m := range messages {
		names[m.ID] = m.Sender.Name
	}
	var b strings.Builder
	b.WriteString("\n\n<代办>\n")
	for _, a := range asks[max(len(asks)-askedMax, 0):] {
		fmt.Fprintf(&b, "- %s ", a.CreatedAt.In(loc).Format("15:04"))
		if name := names[a.MessageID]; name != "" {
			b.WriteString("替" + name)
		}
		fmt.Fprintf(&b, "提出「%s」：", a.Title)
		switch {
		case a.Waiting(now):
			b.WriteString("还在等他点卡片上的“同意”")
		case a.Status == protocol.ResultConfirmation:
			b.WriteString("卡片已经过期，没有收到他的决定")
		case a.Status == protocol.ResultOK:
			b.WriteString("他同意了，已经办好")
		case a.Status == protocol.ResultRejected:
			b.WriteString("他没有同意")
		default:
			b.WriteString("他同意了，但没有办成：" + a.Message)
		}
		b.WriteByte('\n')
	}
	return b.String() + "</代办>\n已经办好的不要再提出。还在等的让他点卡片，只在聊天里说同意不算，也不要再发一张。"
}

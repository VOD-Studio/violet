// Package updates 查询 MofuBot 和网站各自的更新日志，并在 MofuBot 更新后告诉打开了通知的群。
package updates

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"regexp"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/protocol"
)

const (
	botName = "MofuBot"
	// each 是发到群里时每类最多列出的条数，one 是指定版本时的条数。
	each, one = 8, 40
	// total 是没有指定版本时最多列出的条数，保证不会超长、末尾的链接还在。
	total = 20
	// recent 是交给模型的版本数。
	recent = 5
)

// Service 提供更新日志。
type Service struct {
	Sites *site.Service
	Chat  *chat.Service
	// Own 是 MofuBot 自己的版本，最新的在前。
	Own []protocol.Release
}

// claim 匹配“已经把更新日志发出来”的说法。
var claim = regexp.MustCompile(`更新日志[^，。！？\n]{0,6}([发翻贴找搬放](出来|好|到|上来)?|来|好)[了啦咯]|[发翻贴找搬](出来|好|到)?了[^，。！？\n]{0,6}更新日志`)

var (
	_ assistant.Extension = (*Service)(nil)
	_ assistant.Commander = (*Service)(nil)
)

// Tools 实现 assistant.Extension。
func (s *Service) Tools(ctx context.Context, t assistant.Scope) []assistant.Tool {
	own, listed := s.scope(ctx, t)
	if !own && !listed {
		return nil
	}
	properties := []string{`"version":{"type":"string","description":"只看某个版本，不填时看最近几个"}`}
	description := "查网站最近更新了什么。有人问更新了什么、有什么新功能时使用，不要凭印象回答。"
	if own {
		description = "查 MofuBot（你自己）最近更新了什么。有人问更新了什么、有什么新功能时使用，不要凭印象回答。"
		if listed {
			properties = append(properties, `"site":{"type":"boolean","description":"明确问的是网站的更新、不是你的更新时为 true"}`)
		}
	}
	if t.Room {
		properties = append(properties, `"send":{"type":"boolean","description":"对方要你把更新日志发出来时为 true，会把写好的列表直接发到这个聊天室。只是问一句时不填"}`)
	}
	return []assistant.Tool{{
		Name: "mofu_changelog", Title: "查更新日志", Icon: protocol.IconList, Commits: true, Claim: claim, Description: description,
		Parameters: json.RawMessage(`{"type":"object","properties":{` + strings.Join(properties, ",") + `}}`),
		Run: func(ctx context.Context, args json.RawMessage) (string, error) {
			var in struct {
				Version string `json:"version"`
				Site    bool   `json:"site"`
				Send    bool   `json:"send"`
			}
			if len(args) > 0 {
				if err := json.Unmarshal(args, &in); err != nil {
					return "", failure("参数不正确")
				}
			}
			p := s.own()
			if in.Site || !own {
				var err error
				if p, err = s.site(ctx, t.SiteID); err != nil {
					return "", err
				}
			}
			if !in.Send || !t.Room {
				return p.read(in.Version)
			}
			text, err := p.latest(in.Version)
			if err != nil {
				return "", err
			}
			current, err := s.Sites.Get(ctx, t.SiteID)
			if err != nil {
				return "", err
			}
			if err := s.Chat.Post(ctx, current, t.RoomID, text); err != nil {
				return "", failure("没有发出去，如实告诉对方")
			}
			return "更新日志已经发到聊天室，对方看得到，不要再复述。内容：\n" + text, nil
		},
	}}
}

// Commands 实现 assistant.Commander。命令只列 MofuBot 自己的更新。
func (s *Service) Commands(ctx context.Context, t assistant.Scope) []assistant.Command {
	if own, _ := s.scope(ctx, t); !own {
		return nil
	}
	return []assistant.Command{{Name: "changelog", Aliases: []string{"更新日志"}, Description: "看看我最近更新了什么，后面可以写版本号", Run: func(_ context.Context, args string) (string, error) {
		return s.own().latest(args)
	}}}
}

// scope 判断能查哪些更新日志。聊天窗口里的访客不需要知道 MofuBot 的变化，只能查网站登记过的。
func (s *Service) scope(ctx context.Context, t assistant.Scope) (own, listed bool) {
	list, err := s.Sites.Releases(ctx, t.SiteID)
	if err != nil {
		slog.Warn("读取网站的版本更新失败", "site", t.SiteID, "error", err)
	}
	return t.Room || t.Admin, len(list) > 0
}

func failure(message string) error { return &assistant.ToolError{Status: "error", Message: message} }

// Context 实现 assistant.Extension。
func (s *Service) Context(context.Context, assistant.Scope) string { return "" }

// After 实现 assistant.Extension。
func (s *Service) After(context.Context, assistant.Scope, string) {}

// product 是有更新日志的一方：网站，或 MofuBot 自己。两边分开查，不混在一起说。
type product struct {
	name string
	base string
	list []protocol.Release
}

func (s *Service) own() product { return product{botName, "", s.Own} }

func (s *Service) site(ctx context.Context, siteID string) (product, error) {
	current, err := s.Sites.Get(ctx, siteID)
	if err != nil {
		return product{}, err
	}
	list, err := s.Sites.Releases(ctx, siteID)
	return product{cmp.Or(current.Hello.Name, current.Name), current.Hello.URL, list}, err
}

// text 写出 list 里的版本，它们属于 p 并且连续。
func (p product) text(list []protocol.Release, each int) string {
	link := list[0].URL
	if strings.HasPrefix(link, "/") {
		link = strings.TrimSuffix(p.base, "/") + link
	}
	return describe(p.name, list, each, max(each, total), link)
}

// find 返回版本号对应的说明。
func (p product) find(version string) (string, error) {
	for _, r := range p.list {
		if strings.TrimPrefix(r.Version, "v") == strings.TrimPrefix(version, "v") {
			return p.text([]protocol.Release{r}, one), nil
		}
	}
	return "", failure("没有找到这个版本")
}

// latest 写出最新版本，供直接发到聊天室。
func (p product) latest(version string) (string, error) {
	if version = strings.TrimSpace(version); version != "" {
		return p.find(version)
	}
	if len(p.list) == 0 {
		return "", failure("没有提供更新日志")
	}
	return p.text(p.list[:1], each), nil
}

// read 写出最近几个版本，供模型回答。
func (p product) read(version string) (string, error) {
	if version = strings.TrimSpace(version); version != "" {
		return p.find(version)
	}
	if len(p.list) == 0 {
		return "", failure("没有提供更新日志")
	}
	var b strings.Builder
	for _, r := range p.list[:min(len(p.list), recent)] {
		b.WriteString("发布于 " + r.PublishedAt.Format(time.DateOnly) + "：" + p.text([]protocol.Release{r}, each) + "\n\n")
	}
	return b.String() + "挑对方关心的说，不用全部念一遍。", nil
}

// Tick 在 MofuBot 更新之后告诉打开了通知的群。每次更新每个群只说一次，暂时不能说话时留到能说话时。
func (s *Service) Tick(ctx context.Context) error {
	if len(s.Own) == 0 {
		return nil
	}
	rooms, err := s.Chat.Announcements(ctx)
	if err != nil {
		return err
	}
	for _, room := range rooms {
		from := room.Version
		room.Version = s.Own[0].Version
		if from != "" {
			n := 0
			for n < len(s.Own) && after(s.Own[n].Version, from) {
				n++
			}
			if n == 0 {
				continue
			}
			current, err := s.Sites.Get(ctx, room.SiteID)
			if err != nil {
				return err
			}
			err = s.Chat.Post(ctx, current, room.RoomID, "更新好啦！\n\n"+s.own().text(s.Own[:n], each))
			if errors.Is(err, chat.ErrAway) {
				continue
			}
			if errors.Is(err, chat.ErrBlocked) {
				slog.Warn("更新日志含有屏蔽词，没有发送", "site", room.SiteID, "room", room.RoomID)
			} else if err != nil {
				return err
			}
		}
		if err := s.Chat.Announced(ctx, room); err != nil {
			return err
		}
	}
	return nil
}

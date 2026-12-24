// Package updates 查询网站和 MofuBot 自己的更新日志，并在更新后告诉打开了通知的群。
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
	// settle 是发现更新之后等待的时间。网站和 MofuBot 常常一起更新，但不会同时启动好，等一会儿才能合成一条。
	settle = 2 * time.Minute
	// each 是发到群里时每类最多列出的条数，one 是指定版本时的条数。
	each, one = 8, 40
	// total 是没有指定版本时一方最多列出的条数，保证两边合成一条后不会超长、末尾的链接还在。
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
	// Settle 覆盖 settle，供测试缩短等待。
	Settle time.Duration

	// found 是各个群发现的更新和发现的时间，只由 Tick 使用。
	found map[string]finding
}

// claim 匹配“已经把更新日志发出来”的说法。
var claim = regexp.MustCompile(`更新日志[^，。！？\n]{0,6}([发翻贴找搬放](出来|好|到|上来)?|来|好)[了啦咯]|[发翻贴找搬](出来|好|到)?了[^，。！？\n]{0,6}更新日志`)

type finding struct {
	what string
	at   time.Time
}

var (
	_ assistant.Extension = (*Service)(nil)
	_ assistant.Commander = (*Service)(nil)
)

// Tools 实现 assistant.Extension。
func (s *Service) Tools(ctx context.Context, t assistant.Scope) []assistant.Tool {
	if !s.offered(ctx, t) {
		return nil
	}
	parameters := `{"type":"object","properties":{"version":{"type":"string","description":"只看某个版本，不填时看最近几个"}}}`
	description := "查网站和 MofuBot（你自己）最近更新了什么。有人问更新了什么、有什么新功能时使用，不要凭印象回答。"
	if t.Room {
		parameters = `{"type":"object","properties":{"version":{"type":"string","description":"只看某个版本，不填时看最近几个"},"send":{"type":"boolean","description":"对方要你把更新日志发出来时为 true，会把写好的列表直接发到这个聊天室。只是问一句时不填"}}}`
	}
	return []assistant.Tool{{
		Name: "mofu_changelog", Title: "查更新日志", Icon: protocol.IconList, Commits: true, Claim: claim, Description: description, Parameters: json.RawMessage(parameters),
		Run: func(ctx context.Context, args json.RawMessage) (string, error) {
			var in struct {
				Version string `json:"version"`
				Send    bool   `json:"send"`
			}
			if len(args) > 0 {
				if err := json.Unmarshal(args, &in); err != nil {
					return "", failure("参数不正确")
				}
			}
			if !in.Send || !t.Room {
				return s.read(ctx, t.SiteID, in.Version)
			}
			text, err := s.latest(ctx, t.SiteID, in.Version)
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

// Commands 实现 assistant.Commander。
func (s *Service) Commands(ctx context.Context, t assistant.Scope) []assistant.Command {
	if !s.offered(ctx, t) {
		return nil
	}
	return []assistant.Command{{Name: "changelog", Aliases: []string{"更新日志"}, Description: "看看最近更新了什么，后面可以写版本号", Run: func(ctx context.Context, args string) (string, error) {
		return s.latest(ctx, t.SiteID, args)
	}}}
}

// offered 判断要不要提供更新日志。网站没有登记过版本时，聊天窗口里的访客不需要知道 MofuBot 的变化。
func (s *Service) offered(ctx context.Context, t assistant.Scope) bool {
	if t.Room || t.Admin {
		return true
	}
	list, err := s.Sites.Releases(ctx, t.SiteID)
	if err != nil {
		slog.Warn("读取网站的版本更新失败", "site", t.SiteID, "error", err)
	}
	return len(list) > 0
}

func failure(message string) error { return &assistant.ToolError{Status: "error", Message: message} }

// Context 实现 assistant.Extension。
func (s *Service) Context(context.Context, assistant.Scope) string { return "" }

// After 实现 assistant.Extension。
func (s *Service) After(context.Context, assistant.Scope, string) {}

// product 是有更新日志的一方：网站，或 MofuBot 自己。
type product struct {
	name string
	base string
	list []protocol.Release
}

func (s *Service) products(ctx context.Context, siteID string) ([]product, error) {
	current, err := s.Sites.Get(ctx, siteID)
	if err != nil {
		return nil, err
	}
	list, err := s.Sites.Releases(ctx, siteID)
	if err != nil {
		return nil, err
	}
	return []product{{cmp.Or(current.Hello.Name, current.Name), current.Hello.URL, list}, {botName, "", s.Own}}, nil
}

// text 写出 list 里的版本，它们属于 p 并且连续。
func (p product) text(list []protocol.Release, each int) string {
	link := list[0].URL
	if strings.HasPrefix(link, "/") {
		link = strings.TrimSuffix(p.base, "/") + link
	}
	return describe(p.name, list, each, max(each, total), link)
}

// find 返回版本号对应的说明，两边都有时都写出来。
func (s *Service) find(ctx context.Context, siteID, version string) (string, error) {
	products, err := s.products(ctx, siteID)
	if err != nil {
		return "", err
	}
	var parts []string
	for _, p := range products {
		for _, r := range p.list {
			if strings.TrimPrefix(r.Version, "v") == strings.TrimPrefix(version, "v") {
				parts = append(parts, p.text([]protocol.Release{r}, one))
			}
		}
	}
	if len(parts) == 0 {
		return "", failure("没有找到这个版本")
	}
	return strings.Join(parts, "\n\n"), nil
}

// latest 写出最新版本，供直接发到聊天室。
func (s *Service) latest(ctx context.Context, siteID, version string) (string, error) {
	if version = strings.TrimSpace(version); version != "" {
		return s.find(ctx, siteID, version)
	}
	products, err := s.products(ctx, siteID)
	if err != nil {
		return "", err
	}
	var parts []string
	for _, p := range products {
		if len(p.list) > 0 {
			parts = append(parts, p.text(p.list[:1], each))
		}
	}
	return strings.Join(parts, "\n\n"), nil
}

// read 写出最近几个版本，供模型回答。
func (s *Service) read(ctx context.Context, siteID, version string) (string, error) {
	if version = strings.TrimSpace(version); version != "" {
		return s.find(ctx, siteID, version)
	}
	products, err := s.products(ctx, siteID)
	if err != nil {
		return "", err
	}
	var b strings.Builder
	for _, p := range products {
		for _, r := range p.list[:min(len(p.list), recent)] {
			b.WriteString("发布于 " + r.PublishedAt.Format(time.DateOnly) + "：" + p.text([]protocol.Release{r}, each) + "\n\n")
		}
		if len(p.list) == 0 {
			b.WriteString(p.name + " 没有提供更新日志。\n\n")
		}
	}
	return b.String() + "挑对方关心的说，不用全部念一遍。", nil
}

// Tick 在更新之后告诉打开了通知的群。每次更新每个群只说一次，暂时不能说话时留到能说话时。
func (s *Service) Tick(ctx context.Context) error {
	rooms, err := s.Chat.Announcements(ctx)
	if err != nil {
		return err
	}
	found := map[string]finding{}
	for _, room := range rooms {
		products, err := s.products(ctx, room.SiteID)
		if err != nil {
			return err
		}
		own := ""
		if len(s.Own) > 0 {
			own = s.Own[0].Version
		}
		if room.Version == "" {
			// 以已经登记的最新版本为起点：正在部署的版本发布得更早，上线后仍然要说。
			room.At, room.Version = time.Now(), cmp.Or(own, "0")
			if list := products[0].list; len(list) > 0 {
				room.At = list[0].PublishedAt
			}
			if err := s.Chat.Announced(ctx, room); err != nil {
				return err
			}
			continue
		}
		fresh := []func(protocol.Release) bool{
			func(r protocol.Release) bool { return r.PublishedAt.Unix() > room.At.Unix() },
			func(r protocol.Release) bool { return after(r.Version, room.Version) },
		}
		var parts []string
		what := ""
		for i, p := range products {
			n := 0
			for n < len(p.list) && fresh[i](p.list[n]) {
				n++
			}
			if n == 0 {
				continue
			}
			parts = append(parts, p.text(p.list[:n], each))
			what += p.name + p.list[0].Version + "\n"
			if i == 0 {
				room.At = p.list[0].PublishedAt
			} else {
				room.Version = own
			}
		}
		if len(parts) == 0 {
			continue
		}
		key := room.SiteID + "\n" + room.RoomID
		f := s.found[key]
		if f.what != what {
			f = finding{what, time.Now()}
		}
		found[key] = f
		if time.Since(f.at) < cmp.Or(s.Settle, settle) {
			continue
		}
		current, err := s.Sites.Get(ctx, room.SiteID)
		if err != nil {
			return err
		}
		err = s.Chat.Post(ctx, current, room.RoomID, "更新好啦！\n\n"+strings.Join(parts, "\n\n"))
		if errors.Is(err, chat.ErrAway) {
			found[key] = finding{what, time.Now()}
			continue
		}
		if errors.Is(err, chat.ErrBlocked) {
			slog.Warn("更新日志含有屏蔽词，没有发送", "site", room.SiteID, "room", room.RoomID)
		} else if err != nil {
			return err
		}
		if err := s.Chat.Announced(ctx, room); err != nil {
			return err
		}
	}
	s.found = found
	return nil
}

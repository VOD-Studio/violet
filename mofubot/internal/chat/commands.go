package chat

import (
	"context"
	"fmt"
	"strings"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/protocol"
)

// Commands 列出一个聊天室里现在能用的命令，供网站在输入框里提示。聊天室不必转交过消息。
func (s *Service) Commands(ctx context.Context, current *site.Site, in protocol.ChatCommandsRequest) ([]protocol.ChatCommand, error) {
	if in.Room.ID == "" || len(in.Room.ID) > 200 || strings.HasPrefix(in.Room.ID, ExternalPrefix) {
		return nil, fmt.Errorf("%w: 聊天室的 id 必须为 1-200 字节，且不能以 %s 开头", ErrInvalid, ExternalPrefix)
	}
	config, p, err := s.profile(ctx, current.ID, in.Room.ID)
	if err != nil {
		return nil, err
	}
	if !config.Chat.Enabled {
		return nil, ErrDisabled
	}
	out := []protocol.ChatCommand{}
	if in.Room.Comments {
		return out, nil // 评论区不执行命令
	}
	list := controls
	if in.Room.Direct && s.Outlet != nil {
		linkable, err := s.Outlet.Linkable(ctx, current.ID)
		if err != nil {
			return nil, err
		}
		if linkable {
			list = append(list[:len(list):len(list)], assistant.Command{Name: "bind", Aliases: []string{"绑定"}, Description: "绑定你在其他聊天平台上的账号"})
		}
	}
	// 同名时 controls 先执行，与 Receive 的顺序一致。
	list = append(list[:len(list):len(list)], s.Assistant.Commands(ctx, assistant.Scope{SiteID: current.ID, Owner: "room:" + in.Room.ID, Persona: p, Room: true, RoomID: in.Room.ID, Admin: in.Admin})...)
	seen := map[string]bool{}
	for _, c := range list {
		if seen[c.Name] {
			continue
		}
		seen[c.Name] = true
		out = append(out, protocol.ChatCommand{Name: c.Name, Aliases: c.Aliases, Description: c.Description, Source: c.Source, Admin: c.Admin, RequiresMention: c.Mention && !in.Room.Direct})
	}
	return out, nil
}

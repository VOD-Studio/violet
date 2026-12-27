package mofubot

import (
	"context"
	"time"
)

// LinkPage 是站内绑定其他聊天平台账号的页面，登记给 MofuBot 后，它会带上参数 channel 发给平台上的人。
const LinkPage = "/link-account"

// LinkChannel 是其他聊天平台上的一个机器人，字段与接入协议一致。
type LinkChannel struct {
	ID string `json:"id"`
	// Kind 例如 telegram，Platform 是给人看的名称。
	Kind     string `json:"kind"`
	Platform string `json:"platform"`
	// Name 和 Avatar 是在那里接待的机器人，各个平台可能不同。
	Name   string `json:"name"`
	Avatar string `json:"avatar"`
	// Available 为假时现在不能绑定。
	Available bool            `json:"available"`
	Links     []LinkedAccount `json:"links"`
}

// LinkedAccount 是用户在一个平台上已经绑定的账号。
type LinkedAccount struct {
	Person string `json:"person"`
	Name   string `json:"name"`
	// Handle 是平台上的用户名，不含 @，可能为空。
	Handle    string    `json:"handle"`
	CreatedAt time.Time `json:"created_at"`
}

// LinkStarted 是刚开始的一次绑定，只能使用一次。
type LinkStarted struct {
	// URL 打开平台上和机器人的私聊，不支持的平台为空，这时请用户把 Text 发给机器人。
	URL       string    `json:"url"`
	Text      string    `json:"text"`
	ExpiresAt time.Time `json:"expires_at"`
}

// LinkChannels 列出用户能绑定的平台，尚未连接到 MofuBot 时为空。
func (s *Service) LinkChannels(ctx context.Context, userID string) ([]LinkChannel, error) {
	if s.Embed() == nil {
		return []LinkChannel{}, nil
	}
	list, err := s.client.LinkChannels(ctx, userID)
	if err != nil || list == nil {
		return []LinkChannel{}, err
	}
	return list, nil
}

// StartLink 开始一次绑定。平台上会念出名字请对方核对，显示名可以重复，因此带上用户名。
func (s *Service) StartLink(ctx context.Context, user User, channel string) (*LinkStarted, error) {
	if user.DisplayName != "" && user.DisplayName != user.Name {
		user.Name = user.DisplayName + "（" + user.Name + "）"
	}
	return s.client.StartLink(ctx, user, channel)
}

// RemoveLink 解除用户自己的一个绑定。
func (s *Service) RemoveLink(ctx context.Context, userID, channel, person string) error {
	return s.client.RemoveLink(ctx, userID, channel, person)
}

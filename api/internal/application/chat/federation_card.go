package chat

import (
	"context"
	"encoding/json"
	"net/url"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"

	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

// FederationCardPrefix 是卡片消息在聊天正文里的标记，会话列表与旧客户端用它显示一行文字。
const FederationCardPrefix = "[卡片] "

// FederationCard 是机器人在跨站房间里的权限申请或执行确认，内容由房间持有方的边车生成。
//
// 它随消息广播给全体成员，因此不含当前查看者；由浏览器按登录用户决定显示哪种界面。
type FederationCard struct {
	Content v1.CardState `json:"content"`
	// Bot 是机器人的联邦地址。
	Bot string `json:"bot"`
	// Fallback 供不认识这张卡片的浏览器显示。
	Fallback string `json:"fallback"`
	// People 是卡片里提到的人，键为联邦地址；本站查不到的不列出。
	People map[string]FederationCardPerson `json:"people"`
	// ID 是卡片消息的联邦 ID，只用于调用边车。
	ID string `json:"-"`
}

// FederationCardPerson 是显示一个人所需的资料。
type FederationCardPerson struct {
	Name   string `json:"name"`
	Avatar string `json:"avatar,omitempty"`
}

// Addresses 列出卡片里提到的联邦地址。
func (c FederationCard) Addresses() []string {
	seen := map[string]bool{"": true}
	var out []string
	add := func(address string) {
		if !seen[address] {
			seen[address] = true
			out = append(out, address)
		}
	}
	add(c.Bot)
	add(c.Content.RequestedBy)
	if c.Content.Continue != nil {
		add(c.Content.Continue.AskedBy)
	}
	if c.Content.Image != nil {
		add(c.Content.Image.User)
	}
	for _, block := range c.Content.Blocks {
		add(block.From)
	}
	if c.Content.Result != nil {
		add(c.Content.Result.AnsweredBy)
	}
	return out
}

// CheckFederationCardAnswer 判断 actor 现在能否答复这张卡片。持有方会再核对一次，这里先挡住明显无效的请求。
func CheckFederationCardAnswer(card v1.CardState, actor, domain string, siteAdmin bool, now time.Time) error {
	if card.Version != v1.CardVersion || card.Result != nil || !now.Before(card.ExpiresAt) {
		return FederationError{Status: 409, Code: v1.ErrorCodeConflict}
	}
	for _, address := range card.Answerers.Users {
		if address == actor {
			return nil
		}
	}
	if siteAdmin && card.Answerers.SiteAdmin == domain {
		return nil
	}
	return FederationError{Status: 403, Code: v1.ErrorCodeForbidden}
}

func (s *Service) WithFederationCard(lookup func(context.Context, uuid.UUID, uuid.UUID) (*FederationCard, error)) {
	s.federationCard = lookup
}

func (s *Service) messageFederationCard(ctx context.Context, message *domainchat.Message) (*FederationCard, error) {
	if s.federationCard == nil || !strings.HasPrefix(message.Content(), FederationCardPrefix) {
		return nil, nil
	}
	card, err := s.federationCard(ctx, message.ConversationID().UUID(), message.ID().UUID())
	if err != nil || card == nil || card.Content.Image == nil {
		return card, err
	}
	// 边车签名的地址会过期，浏览器一律经本站读取。
	card.Content.Image.URL = ""
	if id := card.Content.Image.MediaID; id != "" {
		card.Content.Image.URL = "/api/v1/chat/conversations/" + message.ConversationID().String() + "/messages/" + message.ID().String() + "/federated-media/" + url.PathEscape(id)
	}
	return card, nil
}

// federationCardMedia 返回卡片引用的图片；不属于这张卡片时返回 false。
func (s *Service) federationCardMedia(ctx context.Context, room, message shared.ID, mediaID string) (v1.MediaItem, bool, error) {
	if s.federationCard == nil {
		return v1.MediaItem{}, false, nil
	}
	card, err := s.federationCard(ctx, room.UUID(), message.UUID())
	if err != nil || card == nil || card.Content.Image == nil || card.Content.Image.MediaID != mediaID {
		return v1.MediaItem{}, false, err
	}
	// 实际类型以边车返回的为准，代理时只放行图片。
	return v1.MediaItem{MediaID: mediaID, MimeType: "image/png"}, true, nil
}

// FederationCardAnswer 是用户在卡片上的答复。
type FederationCardAnswer struct {
	Action string                     `json:"action"`
	Values map[string]json.RawMessage `json:"values,omitempty"`
}

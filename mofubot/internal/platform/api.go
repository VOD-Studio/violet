package platform

import (
	"context"

	"github.com/VOD-Studio/mofubot/internal/broker"
)

// api 是用密钥收发消息的外部程序。程序主动来取消息，因此没有连接要维持。
type api struct {
	id     string
	broker *broker.Broker
}

func (a *api) abilities() abilities { return abilities{Pictures: true, Voice: true, Groups: true} }

func (a *api) reachable(string) bool { return a.broker.Online(a.id) }

func (a *api) run(ctx context.Context, h host) error {
	h.ready("", "")
	<-ctx.Done()
	return nil
}

func (a *api) send(_ context.Context, out outgoing) (string, error) {
	return out.ID, a.broker.Send(a.id, out.ChatOutgoing)
}

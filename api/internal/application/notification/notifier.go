package notification

import (
	"context"
	"encoding/json"
	"sync"

	"github.com/rs/zerolog"

	appshared "violet-api/internal/application/shared"
	domainnotification "violet-api/internal/domain/notification"
	domainshared "violet-api/internal/domain/shared"
)

// SSEEvent SSE 推送的通知事件（序列化为 SSE data 行）。
type SSEEvent struct {
	ID         string         `json:"id"`
	SourceType string         `json:"source_type"`
	SourceID   string         `json:"source_id"`
	Title      string         `json:"title"`
	Body       string         `json:"body"`
	Payload    map[string]any `json:"payload"`
	// Structured 由 payload 保留键提升的结构化字段，与列表读模型同源（见 structuredFromPayload）
	Structured
	CreatedAt string `json:"created_at"`
}

// Notifier 通知推送端口。subscriber 写入通知后调用 Push 推给在线用户。
//
// 不在线用户：通知已落 DB，下次打开铃铛时自然看到。
// 由 infrastructure 层或本包的 ConnectionManager 实现。
type Notifier interface {
	// Push 给指定用户的所有在线 SSE 连接推送通知。
	Push(userID domainshared.ID, event SSEEvent)
}

// NoopNotifier 空实现（N3 未接入前 / 测试用）。
type NoopNotifier struct{}

func (NoopNotifier) Push(domainshared.ID, SSEEvent) {}

// ConnectionManager 维护在线用户的 SSE 连接池。
//
// 同一用户多标签页 = 多连接（[]chan）。Push 广播到全部连接。
// 线程安全：conns map 受 mutex 保护。单实例进程内有效——
// 多实例水平扩展时需 Redis pub/sub 广播（PRD-0015 扩展点，当前不做）。
type ConnectionManager struct {
	mu    sync.Mutex
	conns map[domainshared.ID][]chan SSEEvent
	log   zerolog.Logger
}

// NewConnectionManager 构造连接管理器。
func NewConnectionManager(log zerolog.Logger) *ConnectionManager {
	return &ConnectionManager{
		conns: make(map[domainshared.ID][]chan SSEEvent),
		log:   log,
	}
}

// Register 注册一个用户的 SSE 连接，返回接收 channel + 注销函数。
//
// channel 缓冲为 16：通知高频时缓冲防 Push 阻塞；
// 缓冲满时 Push 非阻塞丢弃（通知不比连接稳定性重要——丢的下次拉列表补）。
func (m *ConnectionManager) Register(userID domainshared.ID) (<-chan SSEEvent, func()) {
	ch := make(chan SSEEvent, 16)

	var closeOnce sync.Once

	m.mu.Lock()
	m.conns[userID] = append(m.conns[userID], ch)
	m.mu.Unlock()

	cleanup := func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		conns := m.conns[userID]
		for i, c := range conns {
			if c == ch {
				m.conns[userID] = append(conns[:i], conns[i+1:]...)
				break
			}
		}
		if len(m.conns[userID]) == 0 {
			delete(m.conns, userID)
		}
		closeOnce.Do(func() { close(ch) })
	}
	return ch, cleanup
}

// Push 给指定用户的所有在线连接推送通知。
//
// 持锁发送：cleanup 在锁内 close(ch)，锁外发送会与 close 竞态导致
// send on closed channel panic。select default 非阻塞，持锁时间可忽略。
func (m *ConnectionManager) Push(userID domainshared.ID, event SSEEvent) {
	m.mu.Lock()
	defer m.mu.Unlock()

	for _, ch := range m.conns[userID] {
		select {
		case ch <- event:
		default:
			// 缓冲满，丢弃——用户下次拉列表时补
			m.log.Warn().Str("user_id", userID.String()).Msg("SSE 连接缓冲满，通知丢弃")
		}
	}
}

// --- PushingSubscriber ---

// PushingSubscriber 包装 Subscriber，写入通知后通过 Notifier 推送。
//
// 与裸 Subscriber 的区别：Handle 在 store.Save 成功后调用 notifier.Push。
// 单实例时 Notifier 是 ConnectionManager；测试时可注入 NoopNotifier。
type PushingSubscriber struct {
	*Subscriber
	notifier    Notifier
	browserPush BrowserPusher
}

// NewPushingSubscriber 构造带推送的 subscriber。
func NewPushingSubscriber(
	store domainnotification.NotificationRepository,
	lookups Lookups,
	notifier Notifier,
	browserPush BrowserPusher,
	log zerolog.Logger,
) *PushingSubscriber {
	if browserPush == nil {
		browserPush = NoopBrowserPusher{}
	}
	return &PushingSubscriber{
		Subscriber:  NewSubscriber(store, lookups, log),
		notifier:    notifier,
		browserPush: browserPush,
	}
}

// Subscribe 注册到事件总线。
func (s *PushingSubscriber) Subscribe(bus appshared.EventBus) {
	bus.Subscribe("", s.Handle)
}

// Handle 处理事件 → 写通知 → 推送。
func (s *PushingSubscriber) Handle(ctx context.Context, event domainshared.DomainEvent) error {
	for _, n := range s.persist(ctx, event) {
		// 推送给在线用户
		s.notifier.Push(n.UserID(), NewSSEEvent(n))
		if !browserPushOwnedElsewhere(n.SourceType()) {
			// 浏览器系统通知：页面在后台或已关闭时的唯一送达通道，与 SSE 并行
			s.browserPush.PushBrowser(ctx, n.UserID(), BrowserNotification{
				SourceType: n.SourceType(),
				Title:      n.Title(),
				Body:       n.Body(),
				URL:        notificationURL(n.SourceType(), n.Payload()),
			})
		}
	}
	return nil
}

// browserPushOwnedElsewhere 报告该来源的浏览器系统通知是否已由别的上下文负责。
//
// 频道点名提及：聊天上下文发消息时已按聊天推送订阅推过「有人提到了你」（且绕过静音），
// 两套订阅常落在同一个浏览器端点上，这里再推就会一条提及弹两次。铃铛与 SSE 照常。
func browserPushOwnedElsewhere(sourceType domainnotification.SourceType) bool {
	return sourceType == domainnotification.SourceChatChannelMentioned
}

// EventToJSON 序列化 SSEEvent 为 JSON 字符串（handler 层写 SSE data 行用）。
func EventToJSON(e SSEEvent) string {
	b, _ := json.Marshal(e)
	return string(b)
}

package chat

import (
	"encoding/json"
	"slices"
	"sync"

	domainshared "violet-api/internal/domain/shared"
	"github.com/rs/zerolog"
)

// ConnectionManager 维护用户聊天 SSE 连接。
type ConnectionManager struct {
	mu       sync.Mutex
	conns    map[domainshared.ID][]*connection
	log      zerolog.Logger
	listener func(userID domainshared.ID)
}

// connection 是一条 SSE 连接的投递通道；closed 与通道关闭都由管理器的锁保护。
type connection struct {
	ch     chan EventDTO
	closed bool
}

func (c *connection) close() {
	if !c.closed {
		c.closed = true
		close(c.ch)
	}
}

// NewConnectionManager 创建聊天 SSE 连接管理器。
func NewConnectionManager(log zerolog.Logger) *ConnectionManager {
	return &ConnectionManager{conns: make(map[domainshared.ID][]*connection), log: log}
}

// SetPresenceListener 注册在线状态监听：用户的第一条连接建立或最后一条连接断开时调用。
//
// 监听在锁外同步调用，调用方若要做耗时工作须自行异步。
func (m *ConnectionManager) SetPresenceListener(listener func(userID domainshared.ID)) {
	m.mu.Lock()
	m.listener = listener
	m.mu.Unlock()
}

// IsOnline 判断用户当前是否至少有一条聊天 SSE 连接。
func (m *ConnectionManager) IsOnline(userID domainshared.ID) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.conns[userID]) > 0
}

// Register 注册用户连接并返回接收通道与清理函数。
func (m *ConnectionManager) Register(userID domainshared.ID) (<-chan EventDTO, func()) {
	conn := &connection{ch: make(chan EventDTO, 256)}
	m.mu.Lock()
	first := len(m.conns[userID]) == 0
	m.conns[userID] = append(m.conns[userID], conn)
	listener := m.listener
	m.mu.Unlock()
	if first && listener != nil {
		listener(userID)
	}
	cleanup := func() {
		var notify func(userID domainshared.ID)
		m.mu.Lock()
		m.conns[userID] = slices.DeleteFunc(m.conns[userID], func(c *connection) bool { return c == conn })
		if len(m.conns[userID]) == 0 {
			delete(m.conns, userID)
			notify = m.listener
		}
		conn.close()
		m.mu.Unlock()
		if notify != nil {
			notify(userID)
		}
	}
	return conn.ch, cleanup
}

// Push 向用户的所有在线连接广播事件。
//
// 连接积压满时直接断开它，不丢单条事件：丢掉后继续推送会让客户端的续传位置越过缺口，
// 断开则由浏览器带着最后收到的序号重连，补发并重新核对。
func (m *ConnectionManager) Push(userID domainshared.ID, event EventDTO) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, conn := range m.conns[userID] {
		if conn.closed {
			continue
		}
		select {
		case conn.ch <- event:
		default:
			conn.close()
			m.log.Warn().Str("user_id", userID.String()).Msg("聊天 SSE 积压已满，断开连接等待客户端重连")
		}
	}
}

// EventNotifier 返回连接管理器作为 application 端口。
func (m *ConnectionManager) EventNotifier() EventNotifier { return m }

// MarshalEvent 序列化 SSE data 行。
func MarshalEvent(event EventDTO) string {
	data, _ := json.Marshal(event)
	return string(data)
}

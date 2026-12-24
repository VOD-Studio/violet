package broker

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/VOD-Studio/mofubot/protocol"
)

// Ask 是在聊天室里替人提出、由网站请他本人确认的一件事。
type Ask struct {
	ID, SiteID, Function, Title string
	Arguments                   json.RawMessage
	RoomID, MessageID           string
	// Person 是提出要求的人。
	Person string
	// Status 为 ResultConfirmation 时还没有收到他的决定，Message 是没有办成的原因。
	Status               protocol.ResultStatus
	Message              string
	CreatedAt, ExpiresAt time.Time
}

// Waiting 表示卡片还有效，对方还没有决定。
func (a Ask) Waiting(now time.Time) bool {
	return a.Status == protocol.ResultConfirmation && now.Before(a.ExpiresAt)
}

const askColumns = `id, site_id, function, title, arguments, room_id, message_id, person, status, message, created_at, expires_at`

func scanAsk(row interface{ Scan(...any) error }) (a Ask, err error) {
	var args, status string
	var created, expires int64
	err = row.Scan(&a.ID, &a.SiteID, &a.Function, &a.Title, &args, &a.RoomID, &a.MessageID, &a.Person, &status, &a.Message, &created, &expires)
	a.Arguments, a.Status, a.CreatedAt, a.ExpiresAt = json.RawMessage(args), protocol.ResultStatus(status), time.Unix(created, 0), time.Unix(expires, 0)
	return a, err
}

// Asks 返回 since 之后在一个聊天室里请人确认过的事，旧的在前。
func (b *Broker) Asks(ctx context.Context, siteID, roomID string, since time.Time) ([]Ask, error) {
	rows, err := b.db.Read.QueryContext(ctx, `SELECT `+askColumns+` FROM call_log WHERE site_id = ? AND room_id = ? AND room_id <> '' AND expires_at > 0 AND created_at >= ? ORDER BY created_at, rowid`, siteID, roomID, since.Unix())
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var out []Ask
	for rows.Next() {
		a, err := scanAsk(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// logAsk 记下卡片已经发出。对方可能在这之前就作出了决定，那个结果已经在 p 里。
func (b *Broker) logAsk(id, siteID string, p *pending, c protocol.Confirmation) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := b.db.Write.ExecContext(ctx, `UPDATE call_log SET status = ?, expires_at = ? WHERE id = ?`, string(protocol.ResultConfirmation), c.ExpiresAt.Unix(), id); err != nil {
		return err
	}
	b.mu.Lock()
	delete(b.calls, id)
	b.mu.Unlock()
	select {
	case r := <-p.result:
		if r.Status != protocol.ResultConfirmation {
			return b.decide(siteID, id, r)
		}
	default:
	}
	return nil
}

// decide 记下对方的决定，每张卡片只有一次。
func (b *Broker) decide(siteID, id string, r protocol.CallResult) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	a, err := scanAsk(b.db.Write.QueryRowContext(ctx, `UPDATE call_log SET status = ?, message = ?, finished_at = ? WHERE id = ? AND site_id = ? AND room_id <> '' AND status = ? RETURNING `+askColumns,
		string(r.Status), reason(r), b.now().Unix(), id, siteID, string(protocol.ResultConfirmation)))
	if errors.Is(err, sql.ErrNoRows) {
		return ErrUnknownCall
	}
	if err != nil {
		return err
	}
	if b.Decided != nil {
		b.Decided(a, r)
	}
	return nil
}

func reason(r protocol.CallResult) string {
	if r.Error == nil {
		return ""
	}
	return r.Error.Message
}

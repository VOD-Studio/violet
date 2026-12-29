package mofubot

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/redis/go-redis/v9"

	app "violet-api/internal/application/mofubot"
	domain "violet-api/internal/domain/mofubot"
)

const (
	grantPrefix        = "mofubot:grant:"
	userGrantsPrefix   = "mofubot:grants:"
	confirmationPrefix = "mofubot:confirmation:"
	actionCardPrefix   = "mofubot:action:"
	actionLockPrefix   = "mofubot:action-lock:"
	peerCardPrefix     = "mofubot:peer-card:"
	peerActionPrefix   = "mofubot:peer-action:"
)

// Store 用 Redis 保存授权与待确认的操作，到期自动清除。
type Store struct{ rdb *redis.Client }

func NewStore(rdb *redis.Client) *Store { return &Store{rdb} }

var (
	_ app.Store           = (*Store)(nil)
	_ app.ActionCardStore = (*Store)(nil)
	_ app.PeerCards       = (*Store)(nil)
)

func (s *Store) SaveGrant(ctx context.Context, grant domain.Grant, ttl time.Duration) error {
	raw, err := json.Marshal(grant)
	if err != nil {
		return err
	}
	// 索引随最后一次授权续期，其中已过期的编号在读取时跳过。
	pipe := s.rdb.TxPipeline()
	pipe.Set(ctx, grantPrefix+grant.ID, raw, ttl)
	pipe.SAdd(ctx, userGrantsPrefix+grant.UserID, grant.ID)
	pipe.Expire(ctx, userGrantsPrefix+grant.UserID, ttl)
	_, err = pipe.Exec(ctx)
	return err
}

func (s *Store) UserGrants(ctx context.Context, userID string) ([]domain.Grant, error) {
	ids, err := s.rdb.SMembers(ctx, userGrantsPrefix+userID).Result()
	if err != nil {
		return nil, err
	}
	grants := make([]domain.Grant, 0, len(ids))
	for _, id := range ids {
		grant, err := s.Grant(ctx, id)
		if err != nil {
			return nil, err
		}
		if grant != nil {
			grants = append(grants, *grant)
		}
	}
	return grants, nil
}

func (s *Store) DeleteGrants(ctx context.Context, userID string, ids []string) error {
	pipe := s.rdb.TxPipeline()
	for _, id := range ids {
		pipe.Del(ctx, grantPrefix+id)
		pipe.SRem(ctx, userGrantsPrefix+userID, id)
	}
	_, err := pipe.Exec(ctx)
	return err
}

func (s *Store) Grant(ctx context.Context, id string) (*domain.Grant, error) {
	return load[domain.Grant](ctx, s.rdb, grantPrefix+id)
}

func (s *Store) SaveConfirmation(ctx context.Context, c domain.Confirmation, ttl time.Duration) error {
	return s.save(ctx, confirmationPrefix+c.ID, c, ttl)
}

func (s *Store) Confirmation(ctx context.Context, id string) (*domain.Confirmation, error) {
	return load[domain.Confirmation](ctx, s.rdb, confirmationPrefix+id)
}

// ClaimConfirmation 依靠 DEL 的返回值保证并发点击只有一次生效。
func (s *Store) ClaimConfirmation(ctx context.Context, id string) (bool, error) {
	n, err := s.rdb.Del(ctx, confirmationPrefix+id).Result()
	return n == 1, err
}

func (s *Store) SaveActionCard(ctx context.Context, card domain.ActionCard, ttl time.Duration) error {
	return s.save(ctx, actionCardPrefix+card.ID, card, ttl)
}

func (s *Store) ActionCard(ctx context.Context, id string) (*domain.ActionCard, error) {
	return load[domain.ActionCard](ctx, s.rdb, actionCardPrefix+id)
}

func (s *Store) ClaimActionCard(ctx context.Context, id string, ttl time.Duration) (bool, error) {
	return s.rdb.SetNX(ctx, actionLockPrefix+id, "1", ttl).Result()
}

func (s *Store) ReleaseActionCard(ctx context.Context, id string) error {
	return s.rdb.Del(ctx, actionLockPrefix+id).Err()
}

func (s *Store) SavePeerCard(ctx context.Context, cardID, callID string, ttl time.Duration) error {
	return s.rdb.Set(ctx, peerCardPrefix+cardID, callID, ttl).Err()
}

// SavePeerAction 将两种期限分开：原操作一过期即清掉参数，仍能用调用编号回报迟到的审批。
func (s *Store) SavePeerAction(ctx context.Context, cardID, callID string, ttl time.Duration, action app.PeerAction) error {
	raw, err := json.Marshal(action)
	if err != nil {
		return err
	}
	_, err = s.rdb.TxPipelined(ctx, func(pipe redis.Pipeliner) error {
		pipe.Set(ctx, peerCardPrefix+cardID, callID, ttl)
		pipe.SetArgs(ctx, peerActionPrefix+cardID, raw, redis.SetArgs{ExpireAt: action.Deadline})
		return nil
	})
	return err
}

func (s *Store) ClaimPeerAction(ctx context.Context, cardID string) (*app.PeerAction, error) {
	raw, err := s.rdb.GetDel(ctx, peerActionPrefix+cardID).Bytes()
	if errors.Is(err, redis.Nil) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var action app.PeerAction
	if err := json.Unmarshal(raw, &action); err != nil {
		return nil, err
	}
	return &action, nil
}

// ClaimPeerCard 读取的同时删除，同一张卡片只回传一次。
func (s *Store) ClaimPeerCard(ctx context.Context, cardID string) (string, error) {
	callID, err := s.rdb.GetDel(ctx, peerCardPrefix+cardID).Result()
	if errors.Is(err, redis.Nil) {
		return "", nil
	}
	return callID, err
}

func (s *Store) save(ctx context.Context, key string, value any, ttl time.Duration) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return s.rdb.Set(ctx, key, raw, ttl).Err()
}

func load[T any](ctx context.Context, rdb *redis.Client, key string) (*T, error) {
	raw, err := rdb.Get(ctx, key).Bytes()
	if errors.Is(err, redis.Nil) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var value T
	return &value, json.Unmarshal(raw, &value)
}

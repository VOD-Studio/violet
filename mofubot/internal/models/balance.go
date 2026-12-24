package models

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

const balanceTimeout = 10 * time.Second

// KeyBalance 是一个密钥的余额，或者没有查到的原因。
type KeyBalance struct {
	Key
	Balances []llm.Balance `json:"balances"`
	Error    string        `json:"error,omitempty"`
}

// Balances 查询来源每个密钥的余额。来源不提供时返回空列表。
// 几个密钥可能属于同一个账号，余额不能相加，因此分别列出。
func (s *Service) Balances(ctx context.Context, providerID string) ([]KeyBalance, error) {
	r, err := s.ring(ctx, providerID)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, balanceTimeout)
	defer cancel()
	found := make([]*KeyBalance, len(r.clients))
	var wait sync.WaitGroup
	for i, client := range r.clients {
		balancer, ok := client.(llm.Balancer)
		if !ok {
			continue
		}
		wait.Go(func() {
			list, err := balancer.Balance(ctx)
			if errors.Is(err, llm.ErrNoBalance) {
				return
			}
			b := &KeyBalance{Key: describeKey(providerID, r.keys[i]), Balances: list}
			if err != nil {
				b.Balances, b.Error = []llm.Balance{}, err.Error()
			}
			found[i] = b
		})
	}
	wait.Wait()
	out := []KeyBalance{}
	for _, b := range found {
		if b != nil {
			out = append(out, *b)
		}
	}
	return out, nil
}

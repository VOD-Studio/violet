package chat

import (
	"context"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
)

// FederationRichAction describes one chat action submitted to the room owner through Kizuna.
type FederationRichAction struct {
	Kind        string   `json:"kind"`
	TxnID       string   `json:"txn_id"`
	TargetID    string   `json:"target_id,omitempty"`
	Question    string   `json:"question,omitempty"`
	Options     []string `json:"options,omitempty"`
	MultiSelect bool     `json:"multi_select,omitempty"`
	OptionIDs   []string `json:"option_ids,omitempty"`
	// Answer 仅用于 kind 为 card 的答复。
	Answer *FederationCardAnswer `json:"answer,omitempty"`
}

// FederationActionID 由房间、操作者和幂等键推出跨站操作产生的消息 ID，重试时不变。
func FederationActionID(roomID, actor, txn uuid.UUID) uuid.UUID {
	return uuid.NewSHA1(roomID, []byte(actor.String()+":"+txn.String()))
}

// FederationPoll is the current room owner's poll snapshot.
type FederationPoll struct {
	v1.PollCreateContent
	Tally       []v1.PollOptionTally `json:"tally,omitempty"`
	TotalVoters int64                `json:"total_voters"`
	Closed      bool                 `json:"closed"`
	EndedAt     *time.Time           `json:"ended_at,omitempty"`
	Ready       bool                 `json:"ready"`
}

func (s *Service) WithFederationPoll(lookup func(context.Context, uuid.UUID, uuid.UUID) (*FederationPoll, error)) {
	s.federationPoll = lookup
}

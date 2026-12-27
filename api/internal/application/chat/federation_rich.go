package chat

import (
	"context"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"

	domainchat "violet-api/internal/domain/chat"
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

func (s *Service) messageFederationPoll(ctx context.Context, message *domainchat.Message) (*FederationPoll, error) {
	// Polls have a text fallback for older clients. Use that marker to avoid a second lookup for ordinary messages.
	if s.federationPoll == nil || !strings.HasPrefix(message.Content(), "[投票") && !strings.HasPrefix(message.Content(), "［投票") {
		return nil, nil
	}
	return s.federationPoll(ctx, message.ConversationID().UUID(), message.ID().UUID())
}

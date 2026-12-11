package chat

import (
	"context"

	"violet-api/internal/domain/shared"
)

type federationActorContextKey struct{}

// WithFederationActor retains the initiator when a membership write targets another user.
func WithFederationActor(ctx context.Context, actor shared.ID) context.Context {
	return context.WithValue(ctx, federationActorContextKey{}, actor)
}

func FederationActor(ctx context.Context) shared.ID {
	actor, _ := ctx.Value(federationActorContextKey{}).(shared.ID)
	return actor
}

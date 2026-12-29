package chat

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/middleware"
)

func TestSetMemberSilencedRejectsMissingSilencedField(t *testing.T) {
	t.Parallel()

	// h.svc 故意留空：缺省字段必须在进入业务层前被 400 拒绝，不能误触发解除禁言。
	h := NewHandler(nil)

	r := chi.NewRouter()
	r.Patch("/api/v1/chat/conversations/{conversationId}/members/{userId}/silence", h.SetMemberSilenced)

	actorID := domainshared.NewID()
	convID := domainshared.NewID()
	targetID := domainshared.NewID()

	req := httptest.NewRequest(
		http.MethodPatch,
		"/api/v1/chat/conversations/"+convID.String()+"/members/"+targetID.String()+"/silence",
		strings.NewReader(`{}`),
	)
	ctx := context.WithValue(req.Context(), middleware.UserIDKey, actorID.String())
	req = req.WithContext(ctx)

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("missing silenced should return 400, got %d: %s", rec.Code, rec.Body.String())
	}
}

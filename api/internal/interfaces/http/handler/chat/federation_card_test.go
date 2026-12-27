package chat

import (
	"net/http"
	"net/http/httptest"
	"testing"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
)

func TestCardErrorIsReadable(t *testing.T) {
	for status, message := range map[int]string{http.StatusForbidden: "这张卡片不归你处理", http.StatusConflict: "这张卡片已经处理过，或者过期了", http.StatusBadRequest: "联邦请求参数无效"} {
		w := httptest.NewRecorder()
		respondFederationError(w, httptest.NewRequest(http.MethodPost, "/", nil), cardError(appchat.FederationError{Status: status, Code: v1.ErrorCodeConflict}))
		require.Equal(t, status, w.Code)
		require.Contains(t, w.Body.String(), message)
	}
}

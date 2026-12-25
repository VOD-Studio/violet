package llm

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

// dropping 返回一个服务，它对指定的几次请求不回应就断开连接。
func dropping(t *testing.T, drop ...int32) (address string, hits *atomic.Int32) {
	t.Helper()
	hits = new(atomic.Int32)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		now := hits.Add(1)
		for _, n := range drop {
			if n != now {
				continue
			}
			conn, _, err := http.NewResponseController(w).Hijack()
			if err != nil {
				t.Error(err)
				return
			}
			_ = conn.Close()
			return
		}
		var body map[string]string
		if err := decode(r.Body, &body); err != nil || body["text"] != "你好" {
			t.Errorf("第 %d 次请求的内容不对：%v %v", now, body, err)
		}
		_, _ = w.Write([]byte(`{}`))
	}))
	t.Cleanup(server.Close)
	return server.URL, hits
}

func TestStaleConnectionIsReplaced(t *testing.T) {
	address, hits := dropping(t, 2)
	for range 2 {
		if err := postJSON(t.Context(), address, nil, map[string]string{"text": "你好"}, &struct{}{}); err != nil {
			t.Fatal(err)
		}
	}
	if hits.Load() != 3 {
		t.Errorf("复用的连接断开后应换新连接再发一次，共请求 %d 次", hits.Load())
	}
}

func TestFreshConnectionIsNotRepeated(t *testing.T) {
	address, hits := dropping(t, 1)
	err := postJSON(t.Context(), address, nil, map[string]string{"text": "你好"}, &struct{}{})
	if !Dropped(err) || strings.Contains(err.Error(), "http") || hits.Load() != 1 {
		t.Errorf("新连接断开时对方可能已经处理，不应自动重发：%v，请求 %d 次", err, hits.Load())
	}
}

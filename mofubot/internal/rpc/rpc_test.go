package rpc

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"strings"
	"testing"
)

func TestPanicDetailsStayInTheLog(t *testing.T) {
	var logged bytes.Buffer
	old := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logged, nil)))
	t.Cleanup(func() { slog.SetDefault(old) })

	left, right := io.Pipe()
	back, reply := io.Pipe()
	host := New(back, right, func(context.Context, string, json.RawMessage) (any, error) { return nil, nil })
	child := New(left, reply, func(context.Context, string, json.RawMessage) (any, error) { panic("数据库密码") })
	go func() { _ = host.Run(t.Context()) }()
	go func() { _ = child.Run(t.Context()) }()

	err := host.Call(t.Context(), "tool/call", nil, nil)
	if err == nil || err.Error() != "处理时出错了" {
		t.Fatalf("应答不能带出崩溃的细节：%v", err)
	}
	if !strings.Contains(logged.String(), "数据库密码") || !strings.Contains(logged.String(), "goroutine") {
		t.Fatalf("日志应保留原因和堆栈：%s", logged.String())
	}
}

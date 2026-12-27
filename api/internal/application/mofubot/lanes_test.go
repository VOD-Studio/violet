package mofubot

import (
	"context"
	"sync"
	"testing"
	"time"
)

func TestLanesDrainAcceptedCallsOnShutdown(t *testing.T) {
	l := newLanes(1, 5, func(_ string, err error) { t.Error(err) })
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	var workers sync.WaitGroup
	entered, release := make(chan struct{}), make(chan struct{})
	l.add("群", func(context.Context) error {
		close(entered)
		<-release
		return nil
	})
	l.start(ctx, &workers)
	<-entered
	var finished string
	for _, step := range []string{"调用", "普通消息", "答复"} {
		if !l.push("群", laneTask{drain: step != "普通消息", run: func(ctx context.Context) error {
			finished += step
			return ctx.Err()
		}}) {
			t.Error("未接收", step)
		}
	}
	cancel()
	l.stop()
	if l.push("群", laneTask{drain: true}) {
		t.Error("停服后不能再接收新调用")
	}
	close(release)
	workers.Wait()
	if finished != "调用答复" {
		t.Fatalf("已领取的调用和答复应各办一次，跳过普通消息，实际为 %q", finished)
	}
}

func TestLanesKeepOrderWithoutBlockingOthers(t *testing.T) {
	l := newLanes(4, 5, func(_ string, err error) { t.Error(err) })
	order := make(chan string, 8)
	slow := make(chan struct{})
	task := func(name string, wait <-chan struct{}) func(context.Context) error {
		return func(context.Context) error {
			if wait != nil {
				<-wait
			}
			order <- name
			return nil
		}
	}
	next := func() string {
		select {
		case name := <-order:
			return name
		case <-time.After(5 * time.Second):
			t.Fatal("没有执行")
			return ""
		}
	}
	l.add("甲", task("甲1", slow))
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	var workers sync.WaitGroup
	l.start(ctx, &workers)
	l.add("甲", task("甲2", nil))
	l.add("乙", task("乙1", nil))
	if got := next(); got != "乙1" {
		t.Fatalf("甲没做完时乙应先执行，得到 %s", got)
	}
	l.add("甲", task("甲3", nil))
	close(slow)
	for _, want := range []string{"甲1", "甲2", "甲3"} {
		if got := next(); got != want {
			t.Fatalf("同一个聊天室应按顺序执行：%s，应为 %s", got, want)
		}
	}
	workers.Wait()
	if n := l.total.Load(); n != 0 {
		t.Errorf("做完后还剩 %d 个", n)
	}

	hold := make(chan struct{})
	for i := range 6 {
		if ok := l.add("甲", task("", hold)); ok != (i < 5) {
			t.Errorf("第 %d 个：%v", i+1, ok)
		}
	}
	close(hold)
	workers.Wait()
	for range 5 {
		<-order
	}
	cancel()
	l.stop()
	l.add("甲", task("停止后", nil))
	select {
	case name := <-order:
		t.Errorf("停止后不应执行：%s", name)
	default:
	}
}

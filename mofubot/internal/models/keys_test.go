package models

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

// keyServer 按密钥返回不同的状态，并记下依次用了哪些密钥。
func keyServer(t *testing.T, status map[string]int) (address string, used func() string) {
	t.Helper()
	var mu sync.Mutex
	var seen []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		mu.Lock()
		seen = append(seen, key)
		code := status[key]
		mu.Unlock()
		switch code {
		case 0:
			_, _ = w.Write([]byte("data: {\"choices\":[{\"delta\":{\"content\":\"好\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n"))
		default:
			w.WriteHeader(code)
			_, _ = w.Write([]byte(`{"error":{"message":"no"}}`))
		}
	}))
	t.Cleanup(server.Close)
	return server.URL, func() string {
		mu.Lock()
		defer mu.Unlock()
		out := strings.Join(seen, " ")
		seen = nil
		return out
	}
}

func say(t *testing.T, s *Service) error {
	t.Helper()
	_, err := s.Generate(t.Context(), Call{Task: TaskChat}, llm.Request{Messages: []llm.Message{llm.UserText("你好")}}, nil)
	return err
}

func TestKeysTakeOverFromEachOther(t *testing.T) {
	s := newService(t)
	status := map[string]int{"first": http.StatusTooManyRequests, "second": http.StatusPaymentRequired}
	address, used := keyServer(t, status)
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: address, APIKey: "first second\nthird first", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Keys) != 3 {
		t.Fatalf("应有三个密钥：%+v", p.Keys)
	}
	m, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: "m"})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.SetRoute(t.Context(), TaskChat, []string{m.ID}); err != nil {
		t.Fatal(err)
	}
	if err := say(t, s); err != nil || used() != "first second third" {
		t.Fatalf("应依次换到能用的密钥：%v", err)
	}
	if err := say(t, s); err != nil || used() != "third" {
		t.Fatalf("应接着用刚才能用的密钥：%v", err)
	}
	p, err = s.provider(t.Context(), p.ID)
	if err != nil || p.Keys[0].Trouble != llm.KeyLimited || p.Keys[1].Trouble != llm.KeyBroke || p.Keys[2].Trouble != "" {
		t.Fatalf("没有说明哪个密钥用不了：%+v %v", p, err)
	}
	// 都停用时仍然要试，先试最早恢复的。
	status["third"] = http.StatusUnauthorized
	if err := say(t, s); err == nil || !strings.Contains(err.Error(), "3 个密钥都用不了") {
		t.Fatalf("应说明密钥都用不了：%v", err)
	}
	if got := used(); got != "third first second" {
		t.Fatalf("顺序不对：%s", got)
	}

	// 与密钥无关的失败不换密钥。
	status["first"], status["second"], status["third"] = http.StatusBadRequest, 0, 0
	s.Reset()
	if err := say(t, s); err == nil || used() != "first" {
		t.Fatalf("请求本身有问题时不应换密钥：%v", err)
	}

	p, err = s.SaveProvider(t.Context(), Provider{ID: p.ID, Kind: "openai", BaseURL: address, Enabled: true, AddKeys: "fourth second", DropKeys: []string{p.Keys[0].ID}})
	if err != nil || len(p.Keys) != 3 || used() != "" {
		t.Fatalf("增减密钥后应有三个：%+v %v", p, err)
	}
	if err := say(t, s); err != nil || used() != "second" {
		t.Fatalf("移除的密钥不应再用：%v", err)
	}
	was := p.Keys
	p, err = s.SaveProvider(t.Context(), Provider{ID: p.ID, Kind: "openai", BaseURL: address, Enabled: true, KeyOrder: []string{was[2].ID, was[0].ID}})
	if err != nil || len(p.Keys) != 3 || p.Keys[0].ID != was[2].ID || p.Keys[1].ID != was[0].ID || p.Keys[2].ID != was[1].ID {
		t.Fatalf("应按给出的顺序排列，没写到的在最后：%+v %v", p, err)
	}
	if err, got := say(t, s), used(); err != nil || got != "fourth" {
		t.Fatalf("应先用排在第一个的密钥：%q %v", got, err)
	}
	if p, err = s.SaveProvider(t.Context(), Provider{ID: p.ID, Kind: "openai", BaseURL: address, Enabled: true, APIKey: "-"}); err != nil || p.HasKey || len(p.Keys) != 0 {
		t.Fatalf("应清除全部密钥：%+v %v", p, err)
	}
}

func TestKeysRecover(t *testing.T) {
	r, err := newRing(&Provider{Kind: "openai"}, []string{"a", "b"})
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	r.failed(0, llm.KeyRefused, now)
	r.failed(1, llm.KeyLimited, now)
	if got := r.order(now); !reflect.DeepEqual(got, []int{1, 0}) {
		t.Errorf("限流的先恢复，应先试它：%v", got)
	}
	if got := r.order(now.Add(limitedRest)); !reflect.DeepEqual(got, []int{1, 0}) {
		t.Errorf("限流过去后应恢复：%v", got)
	}
	if got := r.troubleOf("a", now.Add(troubledRest)); got != "" {
		t.Errorf("过了停用时间不应再显示：%s", got)
	}
}

func TestMergeProviders(t *testing.T) {
	s := newService(t)
	address, used := keyServer(t, map[string]int{})
	add := func(key, base string, names ...string) (*Provider, map[string]string) {
		t.Helper()
		p, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: base, APIKey: key, Enabled: true})
		if err != nil {
			t.Fatal(err)
		}
		ids := map[string]string{}
		for _, name := range names {
			m, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: name})
			if err != nil {
				t.Fatal(err)
			}
			ids[name] = m.ID
		}
		return p, ids
	}
	a, inA := add("ka", address, "x", "y", "z")
	b, inB := add("kb", address+"/", "x", "y", "z", "w")
	other, inC := add("kc", "https://llm.test/v1", "x")
	for task, list := range map[string][]string{
		TaskChat:   {inB["x"], inC["x"], inA["x"]},
		TaskLight:  {inA["x"], inB["w"], inB["x"]},
		TaskVision: {inB["y"]},
	} {
		if err := s.SetRoute(t.Context(), task, list); err != nil {
			t.Fatal(err)
		}
	}
	if list, err := s.Providers(t.Context()); err != nil || list[0].Twins+list[1].Twins+list[2].Twins != 2 {
		t.Fatalf("应认出相同的来源：%+v %v", list, err)
	}
	if _, err := s.MergeProviders(t.Context(), other.ID); err == nil {
		t.Error("没有相同的来源时应说明")
	}
	p, err := s.MergeProviders(t.Context(), a.ID)
	if err != nil || len(p.Keys) != 2 || p.Twins != 0 {
		t.Fatalf("没有合并密钥：%+v %v", p, err)
	}
	if _, err := s.provider(t.Context(), b.ID); err == nil {
		t.Error("被合并的来源还在")
	}
	routes, err := s.Routes(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for task, want := range map[string][]string{
		TaskChat:   {inA["x"], inC["x"]},
		TaskLight:  {inA["x"], inB["w"]},
		TaskVision: {inB["y"]},
	} {
		if !reflect.DeepEqual(routes[task], want) {
			t.Errorf("%s 的分配变成了 %v，应为 %v", task, routes[task], want)
		}
	}
	models, err := s.Models(t.Context())
	if err != nil || len(models) != 5 {
		t.Fatalf("重复的模型应只留一个：%+v %v", models, err)
	}
	for _, m := range models {
		if m.ProviderID == b.ID {
			t.Errorf("%s 没有移过来", m.Model)
		}
	}
	if err := say(t, s); err != nil || used() != "ka" {
		t.Errorf("合并后用不了：%v", err)
	}
}

func TestFaultsBelongToTasks(t *testing.T) {
	s := newService(t)
	faults := func(task string) map[string]Fault {
		t.Helper()
		out, err := s.Summary(t.Context(), 30)
		if err != nil {
			t.Fatal(err)
		}
		return out.Faults[task]
	}
	call := func(task, id string, err error) {
		s.record(Call{Task: task}, Model{ID: id, Name: id}, llm.Usage{}, time.Now(), err)
	}
	call(TaskSpeech, "a", errors.New("没有余额"))
	call(TaskSpeech, "b", nil)
	call(TaskSpeech, "b", fmt.Errorf("请求失败：%w", context.Canceled))
	if got := faults(TaskSpeech); len(got) != 1 || got["a"].Error != "没有余额" || time.Since(got["a"].At) > time.Minute {
		t.Fatalf("应只有 a 失败：%+v", got)
	}
	test := func(probe, id string, err error) {
		s.record(Call{Task: taskTest, Probe: probe}, Model{ID: id, Name: id}, llm.Usage{}, time.Now(), err)
	}
	test("", "a", nil)
	test(probeVoice, "a", nil)
	if got := faults(TaskSpeech); len(got) != 1 {
		t.Fatalf("打招呼和做音色成功不说明能说话：%+v", got)
	}
	test(TaskSpeech, "a", nil)
	if got := faults(TaskSpeech); len(got) != 0 {
		t.Fatalf("测过说话之后应清除：%+v", got)
	}
	test(TaskEmbedding, "a", errors.New("没有这个接口"))
	test(probeVoice, "a", errors.New("录音太短"))
	if chat, speech, embedding := faults(TaskChat), faults(TaskSpeech), faults(TaskEmbedding); len(chat)+len(speech) != 0 || len(embedding) != 1 {
		t.Fatalf("测试失败只算在测的那项上：对话 %+v，说话 %+v，向量 %+v", chat, speech, embedding)
	}
	test("", "a", errors.New("没有余额"))
	if chat, speech := faults(TaskChat), faults(TaskSpeech); len(chat) != 1 || len(speech) != 0 {
		t.Fatalf("打招呼失败只算在写文字的任务上：对话 %+v，说话 %+v", chat, speech)
	}
	call(TaskChat, "a", nil)

	call(TaskImage, "c", errors.New("断开了"))
	call(TaskChat, "c", nil)
	test("", "c", nil)
	if chat, image := faults(TaskChat), faults(TaskImage); len(chat) != 0 || len(image) != 1 {
		t.Fatalf("画图失败只算在画图上，对话成功也不能抵消：对话 %+v，画图 %+v", chat, image)
	}
	call(TaskLight, "c", errors.New("太久没有回应"))
	if got := faults(TaskChat); len(got) != 1 {
		t.Fatalf("写文字的任务用的是同一种能力：%+v", got)
	}
	call(TaskChat, "c", nil)
	call(TaskImage, "c", nil)
	if chat, image := faults(TaskChat), faults(TaskImage); len(chat)+len(image) != 0 {
		t.Fatalf("成功之后应清除：%+v %+v", chat, image)
	}
}

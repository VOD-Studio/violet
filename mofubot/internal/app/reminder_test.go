package app

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
)

func TestReminders(t *testing.T) {
	h := newHarness(t)
	alice := h.user("alice")
	notices := func(u as) (out struct {
		ConversationID string `json:"conversation_id"`
		NextIn         *int   `json:"next_in"`
	}) {
		t.Helper()
		if err := json.NewDecoder(u.request("GET", "/notices", nil).Body).Decode(&out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	zone, _ := time.LoadLocation("Asia/Shanghai")
	at := time.Now().In(zone).Add(3 * time.Hour).Format("2006-01-02 15:04")
	h.model.script(reply{tools: []toolUse{{"mofu_set_reminder", `{"time":"2001-01-01 09:00","content":"x"}`}}},
		reply{tools: []toolUse{{"mofu_set_reminder", `{"time":"` + at + `","content":"给虎尾兰浇水","repeat":"daily"}`}}}, reply{text: "设好了"})
	first := last(t, alice.say("", "三小时后提醒我浇水", nil), assistant.EventDone)
	if a := first.Data.Actions; len(a) != 2 || a[0].Status != "error" || a[1].Status != "ok" {
		t.Fatalf("设置结果不符：%+v", a)
	}
	if n := notices(alice); n.ConversationID != "" || n.NextIn == nil || *n.NextIn < 10_000 || *n.NextIn > 10_800 {
		t.Fatalf("提醒不应提前送达：%+v", n)
	}
	due := func() {
		t.Helper()
		if _, err := h.app.db.Write.ExecContext(t.Context(), `UPDATE reminders SET due_at = ?`, time.Now().Add(-time.Second).Unix()); err != nil {
			t.Fatal(err)
		}
		if err := h.app.Reminders.Deliver(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	due()
	id := notices(alice).ConversationID
	list, err := h.app.Assistant.Messages(t.Context(), id, 10)
	if err != nil || len(list) != 3 || !strings.Contains(list[2].Text, "给虎尾兰浇水") {
		t.Fatalf("应写入原来的对话：%+v %v", list, err)
	}
	if n := notices(h.user("bob")); n.ConversationID != "" || n.NextIn != nil {
		t.Fatalf("其他用户不应看到：%+v", n)
	}
	if code := h.user("bob").request("POST", "/conversations/"+id+"/read", nil).StatusCode; code != 404 {
		t.Fatalf("不能操作他人的对话：%d", code)
	}
	alice.request("POST", "/conversations/"+id+"/read", nil)
	if n := notices(alice); n.ConversationID != "" || n.NextIn == nil {
		t.Fatalf("已读后仍应等待下一次重复：%+v", n)
	}

	// 对话删除后仍能送达。
	alice.request("DELETE", "/conversations/"+id, nil)
	due()
	if again := notices(alice).ConversationID; again == "" || again == id {
		t.Fatalf("应另开一段对话：%q", again)
	}

	h.model.script(reply{text: "请先登录"})
	h.guest("a").say("", "提醒我", nil)
	if strings.Contains(h.model.lastMessages(), "mofu_set_reminder") {
		t.Error("访客不能设置提醒")
	}
}

func TestTodos(t *testing.T) {
	h := newHarness(t)
	alice := h.user("alice")
	h.model.script(reply{tools: []toolUse{{"mofu_update_todos", `{"add":[{"content":"换盆"},{"content":"买花肥","due":"2001-02-03"}]}`}}},
		reply{tools: []toolUse{{"mofu_list_todos", `{}`}}}, reply{text: "记下了"})
	alice.say("", "记一下要换盆，还要买花肥", nil)
	seen := h.model.lastMessages()
	if !strings.Contains(seen, "增加 2 件") || !strings.Contains(seen, `\"due\":\"2001-02-03\"},{\"id\"`) {
		t.Fatalf("应记下两件，有日期的在前：%s", seen)
	}
	var id string
	if err := h.app.db.Read.QueryRowContext(t.Context(), `SELECT id FROM todos WHERE content = '换盆'`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	finish := toolUse{"mofu_update_todos", `{"done":["` + id + `"]}`}
	h.model.script(reply{tools: []toolUse{finish}}, reply{text: "没有"})
	if done := last(t, h.user("bob").say("", "完成了", nil), assistant.EventDone); done.Data.Actions[0].Status != "error" {
		t.Error("不能更新他人的待办")
	}
	h.model.script(reply{tools: []toolUse{finish}}, reply{text: "好"})
	alice.say("", "盆换好了", nil)
	if seen := h.model.lastMessages(); !strings.Contains(seen, "完成 1 件") || !strings.Contains(seen, "对方记着 2 件待办，其中有今天到期或已经过期的") {
		t.Errorf("应完成一件并知道还有待办：%s", seen)
	}
}

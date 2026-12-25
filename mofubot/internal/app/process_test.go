package app

import (
	"encoding/json"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/protocol"
)

// final 收下一条发言的全部更新，返回最后的样子。
func (r *chatRoom) final() (last protocol.ChatOutgoing, updates int) {
	r.t.Helper()
	for {
		m := r.next()
		if last.ID != "" && m.ID != last.ID {
			r.t.Fatalf("说完之前换了一条发言：%+v → %+v", last, m)
		}
		last, updates = m, updates+1
		if m.Process == nil || m.Process.State == protocol.ProcessDone || m.Process.State == protocol.ProcessStopped {
			return last, updates
		}
	}
}

func TestRoomShowsProcess(t *testing.T) {
	r := newChatRoom(t)
	r.site.Hello.ChatProcess = true
	r.model.script(
		reply{think: "先找找店里的资料", tools: []toolUse{{"mofu_search", `{"query":"龟背竹"}`}}},
		reply{think: "够了", text: "喜欢明亮的散射光\n土干透再浇"},
	)
	asked := r.say("小明", "龟背竹怎么养", mention)
	m, updates := r.final()
	if m.Text != "喜欢明亮的散射光" || m.ReplyTo != asked || updates < 2 {
		t.Fatalf("应先显示过程，再写完同一条：%d %+v", updates, m)
	}
	steps := m.Process.Steps
	if len(steps) != 3 || steps[0].Text != "先找找店里的资料" || steps[0].Status != "ok" || steps[2].Text != "够了" {
		t.Fatalf("步骤不对：%+v", steps)
	}
	if found := steps[1]; found.Title != "查找站内内容" || found.Detail != "龟背竹" || found.Status != "ok" || len(found.Sources) == 0 || found.Sources[0].URL == "" {
		t.Errorf("应带上检索词和找到的内容：%+v", found)
	}
	if rest := r.next(); rest.Text != "土干透再浇" || rest.Process != nil {
		t.Errorf("其余的话照常分条发：%+v", rest)
	}
	r.app.Chat.Wait(t.Context())

	// 一叫它就显示在想了，很快说完的短句也一样。
	r.model.script(reply{think: "嗯", text: "在呢"}, reply{text: "嗯嗯"})
	r.say("小明", "在吗", mention)
	if m := r.next(); m.Text != "" || m.Process == nil || m.Process.State != protocol.ProcessWorking || len(m.Process.Steps) != 0 {
		t.Errorf("应马上显示在想：%+v", m)
	}
	if m, _ := r.final(); m.Text != "在呢" || len(m.Process.Steps) != 1 || m.Process.Steps[0].Text != "嗯" {
		t.Errorf("短句应带上思考：%+v", m)
	}
	r.quiet()
	r.app.Chat.Wait(t.Context())
	r.say("小明", "好", mention)
	if m, _ := r.final(); m.Text != "嗯嗯" || len(m.Process.Steps) != 0 {
		t.Errorf("没有想过也写在同一条里：%+v", m)
	}
	r.app.Chat.Wait(t.Context())

	// 长回答边写边显示，写在同一条里。
	long := strings.Repeat("浇水要看土。", 20) + "\n" + "说完了"
	hold := make(chan struct{})
	r.model.script(reply{text: long, hold: hold})
	r.say("小明", "详细讲讲浇水", mention)
	m = r.next()
	for m.Process != nil && m.Process.State == protocol.ProcessWorking {
		m = r.next()
	}
	if m.Process == nil || m.Process.State != protocol.ProcessWriting || m.Text == "" {
		t.Fatalf("应边写边显示：%+v", m)
	}
	close(hold)
	if m, _ := r.final(); m.Text != long || m.Process.State != protocol.ProcessDone {
		t.Errorf("应完整写在一条里：%+v", m)
	}
	r.app.Chat.Wait(t.Context())

	// 分头查资料时看得到每个助手在做什么。
	r.model.background = map[string]string{"替助手查资料": "虎尾兰最耐旱。"}
	r.model.script(reply{tools: []toolUse{{"mofu_subtasks", `{"tasks":["哪种植物耐旱","哪种植物耐阴"]}`}}}, reply{text: "虎尾兰"})
	r.say("小明", "店里哪种耐旱哪种耐阴", mention)
	m, _ = r.final()
	if len(m.Process.Steps) == 0 || m.Process.Steps[0].Icon != protocol.IconAgent || len(m.Process.Steps[0].Tasks) != 2 {
		t.Fatalf("应列出分出去的事：%+v", m.Process.Steps)
	}
	if task := m.Process.Steps[0].Tasks[1]; task.Title != "哪种植物耐阴" || task.Status != "ok" || task.Note != "" || task.MS == 0 {
		t.Errorf("查完的事应写明用时：%+v", task)
	}
	r.app.Chat.Wait(t.Context())

	// 想过之后决定不说话，不算出错。
	r.model.script(reply{text: "[沉默]"})
	r.say("小明", "你先别说话", mention)
	if m, _ := r.final(); m.Text != "" || m.Process == nil || m.Process.State != protocol.ProcessDone || len(m.Process.Steps) == 0 {
		t.Errorf("不说话也应好好结束：%+v", m)
	}
	r.app.Chat.Wait(t.Context())

	// 出错时停下，不留着转圈。
	r.model.script(reply{tools: []toolUse{{"mofu_search", `{"query":"虎尾兰"}`}}}, reply{status: 500}, reply{status: 500}, reply{status: 500}, reply{status: 500})
	r.say("小明", "虎尾兰呢", mention)
	if m, _ := r.final(); m.Process == nil || m.Process.State != protocol.ProcessStopped {
		t.Errorf("出错时应结束：%+v", m)
	}
	r.app.Chat.Wait(t.Context())

	config, err := r.app.Assistant.Settings.Get(t.Context(), r.siteID)
	if err != nil {
		t.Fatal(err)
	}
	config.Process, config.Stream = settings.ProcessOff, false
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	r.model.replies = nil
	r.model.script(reply{tools: []toolUse{{"mofu_search", `{"query":"虎尾兰"}`}}}, reply{text: "耐阴耐旱"})
	r.say("小明", "虎尾兰怎么养", mention)
	if m := r.next(); m.Text != "耐阴耐旱" || m.Process != nil {
		t.Errorf("关闭后不应展示过程：%+v", m)
	}
}

// 有的模型想完才一次给出摘要，有的只说想过，用时都从开始想算起。
func TestRoomShowsHowLongItThought(t *testing.T) {
	r := newChatRoom(t)
	r.site.Hello.ChatProcess = true
	r.model.script(reply{ponder: 300 * time.Millisecond, think: "想好了", text: "在呢"}, reply{ponder: 300 * time.Millisecond, reasoning: 64, text: "嗯嗯"})
	for _, want := range []string{"想好了", ""} {
		r.say("小明", "在吗", mention)
		m, _ := r.final()
		if s := m.Process.Steps; len(s) != 1 || s[0].Kind != protocol.StepThink || s[0].Status != "ok" || s[0].Text != want || s[0].MS < 300 {
			t.Errorf("应写明想了多久：%+v", m)
		}
		r.app.Chat.Wait(t.Context())
	}
}

func TestThoughtsAreNotSaved(t *testing.T) {
	h := newHarness(t)
	h.model.script(reply{think: "先查一下", tools: []toolUse{{"mofu_search", `{"query":"虎尾兰"}`}}}, reply{text: "耐阴耐旱"})
	alice := h.user("alice")
	done := last(t, alice.say("", "虎尾兰怎么养", nil), assistant.EventDone)
	if len(done.Data.Steps) < 2 || done.Data.Steps[0].Text != "先查一下" {
		t.Fatalf("回答时应展示思考：%+v", done.Data)
	}
	var list struct {
		Conversations []struct {
			ID string `json:"id"`
		} `json:"conversations"`
	}
	if err := json.NewDecoder(alice.request("GET", "/conversations", nil).Body).Decode(&list); err != nil || len(list.Conversations) != 1 {
		t.Fatalf("对话列表不符：%+v %v", list, err)
	}
	raw, err := io.ReadAll(alice.request("GET", "/conversations/"+list.Conversations[0].ID, nil).Body)
	if err != nil || strings.Contains(string(raw), "先查一下") || !strings.Contains(string(raw), `"kind":"think"`) {
		t.Fatalf("历史里只应留下步骤：%s %v", raw, err)
	}
}

// 没有做成的步骤不能显示成做完了。
func TestRoomShowsFailedSteps(t *testing.T) {
	r := newChatRoom(t)
	r.site.Hello.ChatProcess = true
	list, err := r.app.Assistant.Models.Models(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	list[0].Vision = true
	if _, err := r.app.Assistant.Models.SaveModel(t.Context(), list[0]); err != nil {
		t.Fatal(err)
	}
	r.model.mu.Lock()
	r.model.background = map[string]string{"描述这些图片": " ", "有没有真的做到": "乱写"}
	r.model.mu.Unlock()
	r.model.script(reply{text: "这是一盆花"})
	r.say("小明", "帮我看看这是什么", func(m *protocol.ChatMessage) {
		m.Mentioned, m.Images = true, []string{"data:image/png;base64,iVBORw0KGgo="}
	})
	m, _ := r.final()
	got := map[string]string{}
	for _, s := range m.Process.Steps {
		got[s.Title] = s.Status
	}
	if m.Text != "这是一盆花" || got["看图片"] != "error" || len(got) != 1 {
		t.Errorf("应标为没有成功：%s %v", m.Text, got)
	}
}

package app

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/memory"
	"github.com/VOD-Studio/mofubot/internal/settings"
)

type memories struct {
	Available bool
	Enabled   bool
	Profile   string
	Memories  []memory.Memory
}

func (u as) memories() (out memories) {
	u.t.Helper()
	if err := json.NewDecoder(u.request("GET", "/memories", nil).Body).Decode(&out); err != nil {
		u.t.Fatal(err)
	}
	return out
}

func (m *fakeModel) reply(marker, text string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.background == nil {
		m.background = map[string]string{}
	}
	m.background[marker] = text
}

func (m *fakeModel) heard(marker string) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.seen[marker]
}

func TestMemory(t *testing.T) {
	h := newHarness(t)
	alice, bob := h.user("alice"), h.user("bob")
	talk := func(u as, texts ...string) {
		for _, text := range texts {
			h.model.script(reply{text: "嗯"})
			u.say("", text, nil)
		}
	}
	h.model.reply("长期记忆", `好的：{"add":[
		{"kind":"fact","content":"对方养了一只叫团子的橘猫","importance":4,"entities":["团子"]},
		{"kind":"event","content":"团子对百合过敏，家里不能放","importance":5,"entities":["团子","百合"]},
		{"kind":"preference","content":"喜欢好打理的植物","importance":3,"entities":["植物"]}],"profile":"养橘猫的植物爱好者"}`)
	talk(alice, "我养了一只橘猫叫团子", "它对百合过敏", "我喜欢好打理的植物", "有推荐吗")
	h.eventually("整理出记忆", func() bool { return len(alice.memories().Memories) == 3 })
	if seen := h.model.heard("长期记忆"); !strings.Contains(seen, "它对百合过敏") {
		t.Fatalf("没有把对话交给模型：%s", seen)
	}
	h.model.reply("长期记忆", "")

	t.Run("回忆相关内容", func(t *testing.T) {
		talk(alice, "橘猫最近很闹腾")
		seen := h.model.lastMessages()
		for _, want := range []string{"养橘猫的植物爱好者", "叫团子的橘猫", "百合过敏"} {
			if !strings.Contains(seen, want) {
				t.Errorf("没有回忆起 %q", want)
			}
		}
	})
	t.Run("不会泄露给其他人", func(t *testing.T) {
		for _, u := range []as{bob, h.guest("a")} {
			talk(u, "橘猫团子")
			if strings.Contains(h.model.lastMessages(), "百合过敏") || len(u.memories().Memories) > 0 {
				t.Error("看到了别人的记忆")
			}
		}
		id := alice.memories().Memories[0].ID
		if code := bob.request("DELETE", "/memories/"+id, nil).StatusCode; code != 404 {
			t.Errorf("可以删除别人的记忆：%d", code)
		}
	})
	t.Run("用话语更正", func(t *testing.T) {
		id := ""
		for _, m := range alice.memories().Memories {
			if strings.Contains(m.Content, "橘猫") {
				id = m.ID
			}
		}
		h.model.script(reply{tools: []toolUse{{"mofu_remember", fmt.Sprintf(`{"content":"团子其实是三花猫","entities":["团子"],"replaces":%q}`, id)}}}, reply{text: "改好了"})
		alice.say("", "团子是三花不是橘猫", nil)
		raw, _ := json.Marshal(alice.memories())
		if s := string(raw); !strings.Contains(s, "三花猫") || strings.Contains(s, "橘猫") {
			t.Errorf("更正后：%s", s)
		}
	})
	t.Run("删除后不再使用", func(t *testing.T) {
		for _, m := range alice.memories().Memories {
			if strings.Contains(m.Content, "百合") {
				if code := alice.request("DELETE", "/memories/"+m.ID, nil).StatusCode; code != 204 {
					t.Fatal(code)
				}
			}
		}
		talk(alice, "百合")
		if strings.Contains(h.model.lastMessages(), "过敏") {
			t.Error("仍在使用已删除的记忆")
		}
	})
	t.Run("关闭后不记也不用", func(t *testing.T) {
		if code := alice.request("PUT", "/memories", map[string]bool{"enabled": false}).StatusCode; code != 204 {
			t.Fatal(code)
		}
		h.model.reply("长期记忆", `{"add":[{"content":"不该出现","importance":3}]}`)
		talk(alice, "团子一", "团子二", "团子三", "团子四", "团子五")
		h.app.Assistant.Wait(t.Context())
		if seen := h.model.lastMessages(); strings.Contains(seen, "三花") || strings.Contains(seen, "mofu_remember") {
			t.Error("关闭后仍在使用记忆")
		}
		alice.request("PUT", "/memories", map[string]bool{"enabled": true})
		if err := h.app.Memory.Learn(t.Context(), memory.Owner{SiteID: h.siteID, ID: "user:alice"}, true); err != nil {
			t.Fatal(err)
		}
		if raw, _ := json.Marshal(alice.memories()); strings.Contains(string(raw), "不该出现") {
			t.Error("重新打开后整理了关闭期间的对话")
		}
	})
	t.Run("网站可以整体关闭", func(t *testing.T) {
		v := settings.Default()
		v.Memory, v.Widget.Enabled = false, true
		if err := h.app.Assistant.Settings.Save(t.Context(), h.siteID, v); err != nil {
			t.Fatal(err)
		}
		talk(alice, "团子")
		if alice.memories().Available || strings.Contains(h.model.lastMessages(), "三花") {
			t.Error("网站关闭后仍在使用记忆")
		}
	})
}

func TestLongConversationIsSummarized(t *testing.T) {
	h := newHarness(t)
	alice := h.user("alice")
	h.model.reply("概括成给助手", "对方在找耐阴植物")
	h.model.script(reply{text: "好"})
	id := last(t, alice.say("", "第 0 句", nil), assistant.EventStart).ConversationID
	for i := 1; i <= 20; i++ {
		h.model.script(reply{text: "好"})
		alice.say(id, fmt.Sprintf("第 %d 句", i), nil)
	}
	h.app.Assistant.Wait(t.Context())
	h.model.script(reply{text: "好"})
	alice.say(id, "继续", nil)
	seen := h.model.lastMessages()
	if !strings.Contains(seen, "对方在找耐阴植物") || strings.Contains(seen, "第 3 句") || !strings.Contains(seen, "第 20 句") {
		t.Errorf("应以摘要代替较早的消息：%s", seen)
	}
	var saved struct{ Messages []assistant.StoredMessage }
	if err := json.NewDecoder(alice.request("GET", "/conversations/"+id, nil).Body).Decode(&saved); err != nil || len(saved.Messages) != 44 {
		t.Errorf("用户仍应看到完整记录：%d %v", len(saved.Messages), err)
	}
}

package app

import (
	"net/http"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/persona"
)

func TestPresetPersonas(t *testing.T) {
	h := newHarness(t)
	var out struct {
		Presets []struct{ ID, Name string } `json:"presets"`
	}
	if code := h.admin("GET", "personas", nil, &out); code != http.StatusOK || len(out.Presets) < 5 {
		t.Fatalf("缺少内置人设：%d %+v", code, out)
	}
	for _, p := range out.Presets {
		got, err := h.app.Assistant.Personas.Get(t.Context(), p.ID)
		if err != nil || got.Name != p.Name {
			t.Fatalf("内置人设不能选用：%+v %v", got, err)
		}
		if _, err := h.app.Assistant.Personas.Save(t.Context(), got); err == nil {
			t.Fatal("内置人设不应能改写")
		}
		got.ID = ""
		if _, err := h.app.Assistant.Personas.Save(t.Context(), got); err != nil {
			t.Fatalf("内置人设 %s 复制后不能保存：%v", got.Name, err)
		}
	}
}

func TestDraftPersona(t *testing.T) {
	h := newHarness(t)
	h.model.background = map[string]string{"编写人设卡": `{"name":"阿喵","identity":"你是猫娘","style":"毒舌","states":[" ","炸毛"],"state_chance":3,"suggestions":["1","2","3","4","5","6","7"]}`}
	var p persona.Persona
	if code := h.admin("POST", "persona-drafts", []byte(`{"idea":"毒舌猫娘"}`), &p); code != http.StatusOK {
		t.Fatal(code)
	}
	if p.Name != "阿喵" || p.ID != "" || len(p.States) != 1 || p.StateChance != 1 || len(p.Suggestions) != 6 {
		t.Fatalf("没有整理模型的输出：%+v", p)
	}
	h.model.background["编写人设卡"] = `{"style":"温柔"}`
	if code := h.admin("POST", "persona-drafts", []byte(`{"idea":"温柔一点","base":{"id":"p1","name":"阿喵","avatar":"data:image/png;base64,AA==","identity":"你是猫娘","voice":"软软的","voice_ids":{"m":"voc_secret"}}}`), &p); code != http.StatusOK {
		t.Fatal(code)
	}
	if p.ID != "p1" || p.Name != "阿喵" || p.Avatar == "" || p.Identity != "你是猫娘" || p.Style != "温柔" || p.Voice != "软软的" || p.VoiceIDs["m"] != "voc_secret" {
		t.Fatalf("修改时丢了原来的内容：%+v", p)
	}
	if seen := h.model.seen["编写人设卡"]; strings.Contains(seen, "base64") || strings.Contains(seen, "voc_secret") {
		t.Fatal("头像和音色编号不应发给模型")
	}
	if code := h.admin("POST", "persona-drafts", []byte(`{"idea":" "}`), nil); code != http.StatusBadRequest {
		t.Fatal(code)
	}
}

func TestRehearsal(t *testing.T) {
	r := newChatRoom(t)
	send := func(body string, out any) int {
		return r.admin("POST", "rehearsals", []byte(body), out)
	}
	r.model.script(reply{text: "哼，才不是等你\n坐吧"})
	var out chat.Rehearsal
	body := `{"site":"` + r.siteID + `","persona":{"name":"阿喵","identity":"你是猫娘","style":"毒舌"},"messages":[{"text":"我回来了"},{"self":true,"text":"谁啊"},{"text":"是我"}]}`
	if code := send(body, &out); code != http.StatusOK || len(out.Texts) != 2 {
		t.Fatalf("%d %+v", code, out)
	}
	if seen := r.model.lastMessages(); !strings.Contains(seen, "你是猫娘") || !strings.Contains(seen, "你：谁啊") || strings.Contains(seen, "place_order") {
		t.Fatalf("应使用未保存的人设和前文，且只有公开的只读功能：%s", seen)
	}
	r.quiet()
	if rooms, _ := r.app.Chat.Rooms(t.Context(), r.siteID); len(rooms) != 0 {
		t.Fatalf("试聊不应留下聊天室：%+v", rooms)
	}
	for _, bad := range []string{
		`{"site":"` + r.siteID + `","persona":{"name":"阿喵","identity":"x","style":"y"},"messages":[]}`,
		`{"site":"` + r.siteID + `","persona":{"name":"阿喵","identity":"x","style":"y"},"messages":[{"self":true,"text":"我"}]}`,
		`{"site":"` + r.siteID + `","persona":{},"messages":[{"text":"在吗"}]}`,
	} {
		if code := send(bad, nil); code != http.StatusBadRequest {
			t.Fatalf("应当拒绝 %s：%d", bad, code)
		}
	}
}

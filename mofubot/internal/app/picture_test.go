package app

import (
	"encoding/base64"
	"image/color"
	"net/http"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/protocol"
)

func TestDraw(t *testing.T) {
	r := newChatRoom(t)
	v := &vendor{fakeModel: r.model, models: []string{"acme-image"}}
	if code := r.admin("POST", "providers/"+r.addVendor(v)+"/detect", nil, nil); code != http.StatusOK {
		t.Fatal(code)
	}
	ask := []reply{{tools: []toolUse{{"mofu_draw", `{"prompt":"一只晒太阳的鲸鱼"}`}}}, {text: "画好了"}}

	r.model.script(ask...)
	r.say("小明", "画一只鲸鱼", mention)
	if out := r.next(); out.Text != "画好了" {
		t.Fatalf("应先说话：%+v", out)
	}
	if out := r.next(); !strings.HasPrefix(out.Image, "data:image/png;base64,") {
		t.Fatalf("没有发出图片：%+v", out)
	}
	if len(v.painted) != 1 || v.painted[0] != "acme-image：一只晒太阳的鲸鱼" {
		t.Fatalf("请求不符：%v", v.painted)
	}

	alice := r.user("alice")
	r.model.script(ask...)
	data := last(t, alice.say("", "画一只鲸鱼", nil), assistant.EventDone).Data
	if len(data.Pictures) != 1 {
		t.Fatalf("窗口没有收到图片：%+v", data)
	}
	resp, err := http.Get(r.url + data.Pictures[0])
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/png" {
		t.Fatalf("图片读取失败：%d %s", resp.StatusCode, resp.Header.Get("Content-Type"))
	}

	r.model.script(reply{text: "你好"})
	r.guest("c").say("", "画一只鲸鱼", nil)
	if strings.Contains(r.model.lastMessages(), "mofu_draw") {
		t.Error("访客不应能画图")
	}

	config, err := r.app.Assistant.Settings.Get(t.Context(), r.siteID)
	if err != nil {
		t.Fatal(err)
	}
	config.Limits.Pictures = 2
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	r.model.script(ask...)
	alice.say("", "再画一只", nil)
	if len(v.painted) != 2 || !strings.Contains(r.model.lastMessages(), "已经用完") {
		t.Errorf("超出每日上限后不应再画：%v", v.painted)
	}
}

func TestChatSeesPictures(t *testing.T) {
	r := newChatRoom(t)
	list, err := r.app.Assistant.Models.Models(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	list[0].Vision = true
	if _, err := r.app.Assistant.Models.SaveModel(t.Context(), list[0]); err != nil {
		t.Fatal(err)
	}
	picture := "data:image/png;base64," + base64.StdEncoding.EncodeToString(pixel(color.Black))
	config, err := r.app.Assistant.Settings.Get(t.Context(), r.siteID)
	if err != nil {
		t.Fatal(err)
	}
	config.Chat.Frequency = 0
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	// 图片在前、点名在后，机器人没有理会的那条里的图也要看得到。
	r.say("小红", "看我画的", func(m *protocol.ChatMessage) { m.Images = []string{picture} })
	r.quiet()
	r.model.script(reply{text: "挺好看"})
	r.say("小明", "你觉得怎么样", mention)
	r.next()
	if seen := r.model.lastMessages(); !strings.Contains(seen, picture) || !strings.Contains(seen, "附上的图片来自第 1 条") {
		t.Errorf("对话模型没有看到图片：%s", seen)
	}
}

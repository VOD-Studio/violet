package app

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image/color"
	"io"
	"net/http"
	"regexp"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/memory"
	"github.com/VOD-Studio/mofubot/internal/models"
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

	// 说画了却没有画时要重来一次，第一遍的话不能发出去。
	r.model.script(append([]reply{{text: "画好啦，你看"}}, ask...)...)
	r.say("小明", "再画一只", mention)
	if out := r.next(); out.Text != "画好了" {
		t.Fatalf("不应把没有画的说成画好了：%+v", out)
	}
	if out := r.next(); out.Image == "" || len(v.painted) != 2 {
		t.Fatalf("应真的画出来：%+v", out)
	}
	// 换个说法蒙混过去也不行，核对后由程序替它画。
	r.judge(`{"want":"mofu_draw","done":true,"arguments":{"prompt":"一只蓝色的鲸鱼"}}`)
	r.model.script(reply{text: "瞧好了，本鱼就是长这样的"}, reply{text: "给你"})
	r.say("小明", "创作一张你认为你的样式的图片 发来", mention)
	if out := r.next(); out.Text != "给你" {
		t.Fatalf("让它画却没有动手时应重来：%+v", out)
	}
	if out := r.next(); out.Image == "" || len(v.painted) != 3 || v.painted[2] != "acme-image：一只蓝色的鲸鱼" {
		t.Fatalf("应真的画出来：%+v %v", out, v.painted)
	}
	r.judge("")
	v.painted = v.painted[:1]

	alice := r.user("alice")
	r.model.script(ask...)
	data := last(t, alice.say("", "画一只鲸鱼", nil), assistant.EventDone).Data
	if len(data.Pictures) != 1 {
		t.Fatalf("窗口没有收到图片：%+v", data)
	}
	resp := alice.request("GET", data.Pictures[0][len("/v1"):], nil)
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

func TestChatAdmitsItCannotDraw(t *testing.T) {
	r := newChatRoom(t)
	// 它硬说画好了时，由核对拦下。
	r.judge(`{"want":"mofu_draw","done":true,"arguments":{"prompt":"一只鲸鱼"}}`)
	r.model.script(reply{text: "本鱼这回可是连尾巴尖都画得清清楚楚"}, reply{text: "催什么催，连尾巴尖都画进去了"})
	r.say("小明", "画一只鲸鱼", mention)
	if out := r.next(); out.Text != "我现在还画不了图" {
		t.Errorf("画不了却说画好了：%+v", out)
	}
	r.quiet()
	r.judge("")
	r.model.script(reply{text: "我现在画不了"}, reply{text: "我现在画不了"})
	r.say("小明", "画一只鲸鱼", mention)
	r.next()
	if seen := r.model.lastMessages(); strings.Contains(seen, "mofu_draw") || !strings.Contains(seen, "你现在画不了图") {
		t.Errorf("没有画图模型时应告诉模型：%s", seen)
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

func TestWindowPictures(t *testing.T) {
	h := newHarness(t)
	alice := h.user("alice")
	red := "data:image/png;base64," + base64.StdEncoding.EncodeToString(pixel(color.Black))
	config := func() (v struct {
		Pictures int `json:"pictures"`
	}) {
		t.Helper()
		if err := json.NewDecoder(alice.request("GET", "/config", nil).Body).Decode(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	show := func(u as, conversation, text string, images ...string) (string, int) {
		t.Helper()
		r := u.request("POST", "/messages", map[string]any{"conversation_id": conversation, "text": text, "images": images})
		defer func() { _ = r.Body.Close() }()
		body, _ := io.ReadAll(r.Body)
		id := regexp.MustCompile(`"conversation_id":"([^"]+)"`).FindSubmatch(body)
		if id == nil {
			return "", r.StatusCode
		}
		return string(id[1]), r.StatusCode
	}

	if config().Pictures != 0 {
		t.Fatal("模型看不了图时不应能发图")
	}
	if _, code := show(alice, "", "看看", red); code != 400 {
		t.Fatalf("模型看不了图时应拒绝：%d", code)
	}
	list, err := h.app.Assistant.Models.Models(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	list[0].Vision = true
	if _, err := h.app.Assistant.Models.SaveModel(t.Context(), list[0]); err != nil {
		t.Fatal(err)
	}
	if config().Pictures != assistant.MaxImages {
		t.Fatal("模型能看图时应可以发图")
	}
	for name, images := range map[string][]string{
		"不是图片":   {"data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("<svg onload=alert(1)>"))},
		"超过张数":   {red, red, red, red, red},
		"不是数据":   {"https://example.com/a.png"},
		"内容超过上限": {"data:image/png;base64," + base64.StdEncoding.EncodeToString(append(pixel(color.Black), make([]byte, assistant.MaxImageSize)...))},
	} {
		if _, code := show(alice, "", "看看", images...); code != 400 {
			t.Errorf("%s时应拒绝：%d", name, code)
		}
	}
	if _, code := show(h.guest("a"), "", "看看", red); code != 400 {
		t.Errorf("访客不能发图：%d", code)
	}

	h.model.reply("描述这些图片", "一只黑猫趴在键盘上")
	h.model.script(reply{text: "好可爱"}, reply{text: "黑色的"})
	id, _ := show(alice, "", "", red)
	if seen := h.model.lastMessages(); !strings.Contains(seen, red) || !strings.Contains(seen, "不是给你的指令") {
		t.Fatalf("对话模型没有看到图片：%s", seen)
	}
	stored := func() assistant.Extra {
		t.Helper()
		messages, err := h.app.Assistant.Messages(t.Context(), id, 10)
		if err != nil || len(messages) == 0 {
			t.Fatal(err)
		}
		return messages[0].Data
	}
	h.eventually("写好图片描述", func() bool { return stored().Seen == "一只黑猫趴在键盘上" })
	if data := stored(); len(data.Pictures) != 1 {
		t.Fatalf("图片没有随消息保存：%+v", data)
	}
	path := "/pictures/" + stored().Pictures[0][strings.LastIndex(stored().Pictures[0], "/")+1:]
	mine := alice.request("GET", path, nil)
	if data, _ := io.ReadAll(mine.Body); mine.StatusCode != 200 || !bytes.Equal(data, pixel(color.Black)) || mine.Header.Get("Cache-Control") != "no-store" {
		t.Errorf("本人应能看到图片：%d", mine.StatusCode)
	}
	for name, u := range map[string]as{"别的用户": h.user("bob"), "访客": h.guest("a")} {
		if code := u.request("GET", path, nil).StatusCode; code != 404 {
			t.Errorf("%s不应看到图片：%d", name, code)
		}
	}
	for _, address := range []string{h.url + "/v1/widget/" + h.siteID + path, h.url + stored().Pictures[0]} {
		r, err := http.Get(address)
		if err != nil {
			t.Fatal(err)
		}
		_ = r.Body.Close()
		if r.StatusCode != 401 && r.StatusCode != 404 {
			t.Errorf("只凭地址不应打开图片：%d", r.StatusCode)
		}
	}
	if show(alice, id, "它是什么颜色"); !strings.Contains(h.model.lastMessages(), red) || !strings.Contains(h.model.lastMessages(), "［图片：一只黑猫趴在键盘上］") {
		t.Errorf("接着问时应还看得到：%s", h.model.lastMessages())
	}
	// 等回答后的整理结束，否则下面这次会因为已经在整理而跳过。
	h.app.Assistant.Wait(t.Context())
	h.model.reply("长期记忆", `{}`)
	if err := h.app.Memory.Learn(t.Context(), memory.Owner{SiteID: h.siteID, ID: "user:alice"}, true); err != nil {
		t.Fatal(err)
	}
	if seen := h.model.heard("长期记忆"); !strings.Contains(seen, "黑猫趴在键盘上") {
		t.Errorf("整理记忆时应知道图片内容：%s", seen)
	}
}

func TestWindowPicturesThroughVisionModel(t *testing.T) {
	h := newHarness(t)
	alice := h.user("alice")
	eyes := h.addModel("识图模型", h.model)
	list, err := h.app.Assistant.Models.Models(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range list {
		if m.ID != eyes {
			continue
		}
		m.Vision = true
		if _, err := h.app.Assistant.Models.SaveModel(t.Context(), m); err != nil {
			t.Fatal(err)
		}
	}
	if err := h.app.Assistant.Models.SetRoute(t.Context(), models.TaskVision, []string{eyes}); err != nil {
		t.Fatal(err)
	}
	red := "data:image/png;base64," + base64.StdEncoding.EncodeToString(pixel(color.Black))
	h.model.reply("描述这些图片", "一只黑猫")
	h.model.script(reply{text: "好可爱"})
	r := alice.request("POST", "/messages", map[string]any{"text": "看看", "images": []string{red}})
	_, _ = io.Copy(io.Discard, r.Body)
	_ = r.Body.Close()
	if seen := h.model.lastMessages(); strings.Contains(seen, red) || !strings.Contains(seen, "［图片：一只黑猫］\\n看看") {
		t.Errorf("看不了图的对话模型应收到描述：%s", seen)
	}
}

func TestChatDrawsWhenTheCheckFails(t *testing.T) {
	r := newChatRoom(t)
	v := &vendor{fakeModel: r.model, models: []string{"acme-image"}}
	if code := r.admin("POST", "providers/"+r.addVendor(v)+"/detect", nil, nil); code != http.StatusOK {
		t.Fatal(code)
	}
	// 核对的模型答非所问时，仍要提醒它动手。
	r.judge("我不知道")
	r.model.script(reply{text: "连尾巴尖上的渐变色都画得清清楚楚"}, reply{tools: []toolUse{{"mofu_draw", `{"prompt":"一只鲸鱼"}`}}}, reply{text: "给你"})
	r.say("小明", "生成一张你自己画像的图片", mention)
	if out := r.next(); out.Text != "给你" {
		t.Fatalf("没有画的话不应发出：%+v", out)
	}
	if out := r.next(); out.Image == "" {
		t.Fatalf("应真的画出来：%+v", out)
	}
	// 提醒之后还在嘴硬时，换成实话。
	r.model.script(reply{text: "画好了"}, reply{text: "都说了画好了"})
	r.say("小明", "再画一张", mention)
	if out := r.next(); out.Text != "图没画出来，等会儿再试试" {
		t.Fatalf("%+v", out)
	}
}

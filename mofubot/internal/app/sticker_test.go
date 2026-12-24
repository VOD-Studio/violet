package app

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/sticker"
)

func picture(t *testing.T, shade uint8) []byte {
	t.Helper()
	img := image.NewGray(image.Rect(0, 0, 8, 8))
	img.SetGray(0, 0, color.Gray{Y: shade})
	var b bytes.Buffer
	if err := png.Encode(&b, img); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func TestStickers(t *testing.T) {
	h := newHarness(t)
	alice := h.user("alice")
	upload := func(shade uint8) (v struct {
		Sticker sticker.Sticker
		Created bool
	}) {
		if code := h.admin("POST", "stickers", picture(t, shade), &v); code != 200 {
			t.Fatal(code)
		}
		return v
	}
	first := upload(1)
	if !first.Created || first.Sticker.Status != sticker.StatusPending || upload(1).Created {
		t.Fatalf("上传结果不符：%+v", first)
	}
	if code := h.admin("POST", "stickers", []byte("<svg onload=alert(1)>"), nil); code != 400 {
		t.Fatalf("应拒绝非图片：%d", code)
	}
	save := func(v sticker.Sticker) {
		raw, _ := json.Marshal(v)
		if code := h.admin("PUT", "stickers/"+v.ID, raw, nil); code != 200 {
			t.Fatal(code)
		}
	}
	p := persona.Default()
	p.ID, p.StickerChance = "p", 1
	if _, err := h.app.Assistant.Personas.Save(t.Context(), p); err != nil {
		t.Fatal(err)
	}
	config := settings.Default()
	config.PersonaID, config.Widget.Enabled = "p", true
	if err := h.app.Assistant.Settings.Save(t.Context(), h.siteID, config); err != nil {
		t.Fatal(err)
	}

	v := first.Sticker
	v.Description, v.Emotions = "猫猫转圈", []string{"开心", "庆祝"}
	save(v)
	h.model.script(reply{text: "嗯"})
	alice.say("", "今天真开心", nil)
	if strings.Contains(h.model.lastMessages(), "mofu_sticker") {
		t.Error("未审核的表情不能使用")
	}

	v.Status = sticker.StatusApproved
	save(v)
	send := func() string {
		h.model.script(reply{tools: []toolUse{{"mofu_sticker", `{"emotion":"开心"}`}}}, reply{text: "好耶"})
		return last(t, alice.say("", "今天真开心", nil), assistant.EventDone).Data.Sticker
	}
	path := send()
	if path != "/v1/stickers/"+v.ID {
		t.Fatalf("没有附上表情：%q", path)
	}
	resp, err := http.Get(h.url + path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if body, _ := io.ReadAll(resp.Body); !bytes.Equal(body, picture(t, 1)) || resp.Header.Get("Content-Type") != "image/png" {
		t.Error("图片内容不符")
	}
	if got := send(); got != "" {
		t.Errorf("短时间内重复发送了同一张：%q", got)
	}
}

func TestCollectedStickersNeedReview(t *testing.T) {
	h := newHarness(t)
	models := h.app.Assistant.Models
	list, err := models.Models(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	list[0].Vision = true
	if _, err := models.SaveModel(t.Context(), list[0]); err != nil {
		t.Fatal(err)
	}
	service := sticker.New(h.app.db, models)
	if err := service.SaveSettings(t.Context(), sticker.Settings{Collect: true, MaxCollected: 2}); err != nil {
		t.Fatal(err)
	}
	h.model.reply("识别一张图片", `{"sticker":false,"description":"聊天截图"}`)
	if err := service.Collect(t.Context(), h.siteID, picture(t, 1)); err != nil {
		t.Fatal(err)
	}
	h.model.reply("识别一张图片", `{"sticker":true,"description":"小狗点头","emotions":["赞同"]}`)
	for shade := range uint8(3) {
		if err := service.Collect(t.Context(), h.siteID, picture(t, shade+10)); err != nil {
			t.Fatal(err)
		}
	}
	got, err := service.List(t.Context())
	if err != nil || len(got) != 2 {
		t.Fatalf("应丢弃截图并淘汰超出上限的表情：%+v %v", got, err)
	}
	if got[0].Status != sticker.StatusPending || got[0].Emotions[0] != "赞同" {
		t.Errorf("收集的表情应等待审核：%+v", got[0])
	}
	if v, err := service.Pick(t.Context(), "赞同"); v != nil || err != nil {
		t.Errorf("未审核的表情被选中：%+v %v", v, err)
	}
}

func TestStickerPackHTTP(t *testing.T) {
	h := newHarness(t)
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, data := range map[string][]byte{
		"manifest.json":      []byte(`{"name":"克劳德本地组"}`),
		"memes/happy/好耶.png": picture(t, 77),
	} {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}

	var imported struct {
		Pack  sticker.LocalPack `json:"pack"`
		Added int               `json:"added"`
	}
	if code := h.admin("POST", "sticker-packs?name=claude.zip", buf.Bytes(), &imported); code != 200 {
		t.Fatalf("导入压缩包失败：%d", code)
	}
	if imported.Added != 1 || imported.Pack.Title != "克劳德本地组" || imported.Pack.ID == "" {
		t.Fatalf("导入结果不符：%+v", imported)
	}

	var lib struct {
		Stickers []sticker.Sticker   `json:"stickers"`
		Packs    []sticker.LocalPack `json:"packs"`
	}
	if code := h.admin("GET", "stickers", nil, &lib); code != 200 {
		t.Fatalf("读取表情库失败：%d", code)
	}
	if len(lib.Packs) != 1 || lib.Packs[0].ID != imported.Pack.ID {
		t.Fatalf("列表未包含本地压缩包分组：%+v", lib.Packs)
	}
	if code := h.admin("DELETE", "sticker-packs/"+imported.Pack.ID, nil, nil); code != 204 {
		t.Fatalf("删除本地压缩包分组失败：%d", code)
	}

	// 切换到带默认套组的内置 AI 人设时，自动在表情库登记对应套组。
	if code := h.admin("PUT", "sites/"+h.siteID+"/persona", []byte(`{"persona_id":"preset:ojousama"}`), nil); code != 200 {
		t.Fatalf("切换人设失败：%d", code)
	}
	var after struct {
		Settings sticker.Settings `json:"settings"`
	}
	if code := h.admin("GET", "stickers", nil, &after); code != 200 {
		t.Fatalf("读取表情设置失败：%d", code)
	}
	wantKit := "https://github.com/opsCar/claude-daxiaojie-assets/tree/main/chibi-reply-480"
	if len(after.Settings.Kits) == 0 || after.Settings.Kits[0] != wantKit {
		t.Fatalf("切到克劳德大小姐应自动登记对应套组，实际：%+v", after.Settings.Kits)
	}
}

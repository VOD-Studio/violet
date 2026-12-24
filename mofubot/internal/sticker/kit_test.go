package sticker

import (
	"bytes"
	"crypto/sha1" // #nosec G505 -- 与清单的指纹格式一致
	"encoding/hex"
	"encoding/json"
	"image"
	"image/color"
	"image/gif"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/store"
)

// fakeKit 是作者的网站。
type fakeKit struct {
	files map[string][]byte
	metas []map[string]any
	fail  bool
	gifs  int
}

func (k *fakeKit) add(name, emotion, dir string, shade uint8) {
	var b bytes.Buffer
	img := image.NewPaletted(image.Rect(0, 0, 4, 4), color.Palette{color.Gray{Y: shade}})
	_ = gif.Encode(&b, img, nil)
	if _, ok := k.files[name]; !ok {
		k.metas = append(k.metas, map[string]any{"id": "鱼/" + name, "text": "字", "emotion": emotion, "tags": []string{"场景" + name}, "desc": "画面", "dir": dir})
	}
	k.files[name] = b.Bytes()
}

func (k *fakeKit) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.URL.Path == "/kit.json":
		_ = json.NewEncoder(w).Encode(map[string]any{"schema": "sticker-kit/1", "kit": "fish", "packs": []map[string]string{{"key": "鱼", "title": "小鱼"}}, "stickers": k.metas,
			"attribution": map[string]any{"author": "作者", "links": []map[string]string{{"url": "javascript:alert(1)"}, {"url": "https://author.example"}}}})
	case r.URL.Path == "/api/kit/fish":
		items := make([]map[string]string, 0, len(k.files))
		for name, data := range k.files {
			sum := sha1.Sum(data) // #nosec G401 -- 同上
			items = append(items, map[string]string{"id": "鱼/" + name, "pack": "鱼", "file": name + ".gif", "hash": hex.EncodeToString(sum[:])[:12]})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"gif_base": "/gif", "items": items})
	case strings.HasPrefix(r.URL.Path, "/gif/鱼/") && !k.fail:
		k.gifs++
		_, _ = w.Write(k.files[strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/gif/鱼/"), ".gif")])
	default:
		http.Error(w, "限流", http.StatusTooManyRequests)
	}
}

func kitsOf(t *testing.T, s *Service) []Kit {
	t.Helper()
	list, err := s.Kits(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	return list
}

func openTest(t *testing.T) *store.DB {
	t.Helper()
	db, err := store.Open(t.Context(), t.TempDir()+"/test.db")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

func TestSyncKit(t *testing.T) {
	db, err := store.Open(t.Context(), t.TempDir()+"/test.db")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	kit := &fakeKit{files: map[string][]byte{}}
	kit.add("搓手?", "兴奋", "", 1)
	kit.add("互动", "开心", "甲→乙", 2)
	kit.add("嘲笑", "嘲讽", "", 3)
	server := httptest.NewTLSServer(kit)
	defer server.Close()
	s := New(db, nil)
	s.client, s.DefaultKit = server.Client(), server.URL+"/kit.json"

	sync := func() map[string]Sticker {
		t.Helper()
		if err := s.SyncKits(t.Context()); err != nil {
			t.Fatal(err)
		}
		list, err := s.List(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		out := map[string]Sticker{}
		for _, v := range list {
			out[v.Emotions[0]] = v
		}
		return out
	}

	kit.fail = true
	if err := s.SyncKits(t.Context()); err == nil || kitsOf(t, s)[0].Error == "" {
		t.Error("限流时应报告失败并稍后重试")
	}
	kit.fail = false
	got := sync()
	if v := got["兴奋"]; len(got) != 3 || v.Status != StatusApproved || v.Emotions[1] != "场景搓手?" || !strings.Contains(v.Description, "字") {
		t.Fatalf("没有装好套组：%+v", got)
	}
	if got["开心"].Status != StatusPending || got["嘲讽"].Status != StatusPending {
		t.Errorf("互动与嘲讽表情应先审核：%+v", got)
	}
	if v := kitsOf(t, s)[0]; v.Total != 3 || v.Done != 3 || v.Syncing || v.Error != "" {
		t.Errorf("同步情况不符：%+v", v)
	}
	picked := got["兴奋"]
	if credit, err := s.credit(t.Context(), &picked); err != nil || credit == nil || credit.Title != "作者" || credit.URL != "https://author.example" {
		t.Errorf("署名不符：%+v %v", credit, err)
	}

	// 管理员的处理要保留，内容没变时不重复下载。
	if err := s.Delete(t.Context(), got["兴奋"].ID); err != nil {
		t.Fatal(err)
	}
	approved := got["开心"]
	approved.Status = StatusApproved
	if _, err := s.Save(t.Context(), approved.ID, approved); err != nil {
		t.Fatal(err)
	}
	before := kit.gifs
	if got = sync(); len(got) != 2 || kit.gifs != before {
		t.Errorf("不应恢复已删除的表情或重复下载：%+v", got)
	}

	// 作者更新一张、撤下一张。
	kit.add("互动", "开心", "甲→乙", 9)
	delete(kit.files, "嘲笑")
	got = sync()
	if v := got["开心"]; len(got) != 1 || v.ID == approved.ID || v.Status != StatusApproved {
		t.Errorf("没有跟随作者的更新：%+v", got)
	}

	if err := s.SaveSettings(t.Context(), Settings{Kits: []string{"http://insecure.example/kit.json"}}); err == nil {
		t.Error("应拒绝不加密的地址")
	}
	if err := s.SaveSettings(t.Context(), Settings{}); err != nil {
		t.Fatal(err)
	}
	if got = sync(); len(got) != 0 {
		t.Errorf("停用后应移除套组的表情：%+v", got)
	}
}

func TestBuiltinYieldsToOthers(t *testing.T) {
	db, err := store.Open(t.Context(), t.TempDir()+"/test.db")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	s := New(db, nil)
	if err := s.InstallBuiltin(t.Context()); err != nil {
		t.Fatal(err)
	}
	v, _, err := s.Add(t.Context(), []byte("GIF89a....."), SourceUpload, StatusPending)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Save(t.Context(), v.ID, Sticker{Description: "开心地转圈", Status: StatusApproved}); err != nil {
		t.Fatal(err)
	}
	if got, err := s.Pick(t.Context(), "开心"); err != nil || got == nil || got.ID != v.ID {
		t.Errorf("应优先使用自己的表情：%+v %v", got, err)
	}
}

func TestKitGroups(t *testing.T) {
	first, second := &fakeKit{files: map[string][]byte{}}, &fakeKit{files: map[string][]byte{}}
	first.add("甲", "开心", "", 1)
	first.add("共用", "难过", "", 2)
	second.add("乙", "生气", "", 3)
	second.add("共用", "难过", "", 2)
	a, b := httptest.NewTLSServer(first), httptest.NewTLSServer(second)
	defer a.Close()
	defer b.Close()
	s := New(openTest(t), nil)
	s.client = a.Client()
	s.client.Transport.(*http.Transport).TLSClientConfig.InsecureSkipVerify = true // #nosec G402 -- 两个测试服务器
	urlA, urlB := a.URL+"/kit.json", b.URL+"/kit.json"
	apply := func(v Settings) {
		t.Helper()
		if err := s.SaveSettings(t.Context(), v); err != nil {
			t.Fatal(err)
		}
		if err := s.SyncKits(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	feelings := func() string {
		t.Helper()
		list, err := s.emotions(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		slices.Sort(list)
		return strings.Join(slices.DeleteFunc(list, func(v string) bool { return strings.HasPrefix(v, "场景") }), " ")
	}

	apply(Settings{Kits: []string{urlA, " " + urlB + " ", urlA, ""}})
	kits := kitsOf(t, s)
	if len(kits) != 2 || len(kits[0].Packs) != 1 || kits[0].Packs[0].Title != "小鱼" || kits[1].Total != 2 || kits[1].Done != 2 {
		t.Fatalf("两个套组应各自列出分组：%+v", kits)
	}
	if got := feelings(); got != "开心 生气 难过" {
		t.Errorf("新加的分组应直接可用：%s", got)
	}

	// 停用一组：图片还在，但不再使用，也不再去下载更新；另一组也有的那张照常能用。
	first.add("新图", "害羞", "", 4)
	packA, packB, before := kits[0].Packs[0].ID, kits[1].Packs[0].ID, first.gifs
	apply(Settings{Kits: []string{urlA, urlB}, Off: []string{packA, packA, "不存在"}})
	if got := feelings(); got != "生气 难过" || first.gifs != before {
		t.Errorf("停用的分组不应使用或更新：%s", got)
	}
	if v, err := s.Pick(t.Context(), "开心"); err != nil || v != nil {
		t.Errorf("不应选中停用的分组：%+v %v", v, err)
	}
	if v, _ := s.Settings(t.Context()); !slices.Equal(v.Off, []string{packA}) {
		t.Errorf("停用记录不符：%v", v.Off)
	}
	apply(Settings{Kits: []string{urlA, urlB}, Off: []string{packA, packB}})
	if got := feelings(); got != "" || s.Tools(t.Context(), assistant.Scope{}) != nil {
		t.Errorf("全部停用后不应再有表情：%s", got)
	}
	apply(Settings{Kits: []string{urlA, urlB}})
	if got := feelings(); got != "害羞 开心 生气 难过" {
		t.Errorf("重新启用后应补上新图：%s", got)
	}

	// 去掉一个套组，两边都有的图留下；一个失败不影响另一个。
	second.fail = true
	second.add("丙", "困惑", "", 5)
	if err := s.SaveSettings(t.Context(), Settings{Kits: []string{urlB, urlA}}); err != nil {
		t.Fatal(err)
	}
	if err := s.SyncKits(t.Context()); err == nil {
		t.Error("应报告失败的套组")
	}
	if kits = kitsOf(t, s); kits[0].Error == "" || kits[1].Error != "" {
		t.Errorf("失败应只记在出错的套组上：%+v", kits)
	}
	second.fail = false
	if _, err := s.install(t.Context(), []byte("GIF89a....."), SourceKit, Sticker{Description: "上次存到一半", Emotions: []string{"无主"}, Status: StatusApproved}); err != nil {
		t.Fatal(err)
	}
	apply(Settings{Kits: []string{urlA}})
	if got := feelings(); got != "害羞 开心 难过" {
		t.Errorf("去掉套组后应只留下另一个的表情：%s", got)
	}
}

func TestUpgradeSingleKit(t *testing.T) {
	kit := &fakeKit{files: map[string][]byte{}}
	kit.add("甲", "开心", "", 1)
	server := httptest.NewTLSServer(kit)
	defer server.Close()
	s := New(openTest(t), nil)
	s.client = server.Client()
	address := server.URL + "/kit.json"
	v, err := s.install(t.Context(), kit.files["甲"], SourceKit, Sticker{Description: "画面", Emotions: []string{"开心"}, Status: StatusRejected})
	if err != nil {
		t.Fatal(err)
	}
	sum := sha1.Sum(kit.files["甲"]) // #nosec G401 -- 同上
	for key, value := range map[string]any{
		settingsKey: map[string]any{"collect": false, "max_collected": 7, "kit": address},
		oldKitKey:   map[string]any{"url": address, "items": map[string]any{"鱼/甲": map[string]string{"hash": hex.EncodeToString(sum[:])[:12], "sticker": v.ID}}},
	} {
		if err := s.db.SetSetting(t.Context(), key, value); err != nil {
			t.Fatal(err)
		}
	}
	if got, err := s.Settings(t.Context()); err != nil || !slices.Equal(got.Kits, []string{address}) || got.MaxCollected != 7 {
		t.Fatalf("应沿用原来的套组：%+v %v", got, err)
	}
	if err := s.SyncKits(t.Context()); err != nil {
		t.Fatal(err)
	}
	list, err := s.List(t.Context())
	if err != nil || len(list) != 1 || list[0].Status != StatusRejected || kit.gifs != 0 || !slices.Equal(list[0].Groups, []string{address + "#鱼"}) {
		t.Errorf("不应重新下载或丢掉审核结果：%+v %v", list, err)
	}
}

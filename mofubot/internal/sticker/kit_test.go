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
	"strings"
	"testing"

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
		_ = json.NewEncoder(w).Encode(map[string]any{"schema": "sticker-kit/1", "kit": "fish", "stickers": k.metas,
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
		if err := s.SyncKit(t.Context()); err != nil {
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
	if err := s.SyncKit(t.Context()); err == nil || s.KitStatus().Error == "" {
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
	if v := s.KitStatus(); v.Total != 3 || v.Done != 3 || v.Syncing || v.Error != "" {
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

	if err := s.SaveSettings(t.Context(), Settings{Kit: "http://insecure.example/kit.json"}); err == nil {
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

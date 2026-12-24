package sticker

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/gif"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/persona"
)

func pngBytes(shade uint8) []byte {
	var b bytes.Buffer
	img := image.NewGray(image.Rect(0, 0, 4, 4))
	img.SetGray(0, 0, color.Gray{Y: shade})
	_ = png.Encode(&b, img)
	return b.Bytes()
}

func gifBytes(shade uint8) []byte {
	var b bytes.Buffer
	img := image.NewPaletted(image.Rect(0, 0, 4, 4), color.Palette{color.Gray{Y: shade}})
	_ = gif.Encode(&b, img, nil)
	return b.Bytes()
}

func makeZip(t *testing.T, files map[string][]byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, data := range files {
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
	return buf.Bytes()
}

func TestSyncArchiveAndDSHManifest(t *testing.T) {
	img1, img2 := pngBytes(10), pngBytes(20)
	var srv *httptest.Server
	srv = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/archive.json":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"name": "档案馆示例",
				"site": srv.URL,
				"stickers": []map[string]any{
					{"alt": "大肥鱼开心转圈", "tags": []string{"开心", "卖萌"}, "original": srv.URL + "/img/1.png"},
				},
			})
		case "/dsh.json":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"id":   "ds-quotes",
				"name": "鲸鱼娘语录",
				"site": srv.URL,
				"memes": []map[string]any{
					{"url": srv.URL + "/img/2.png", "tag": "angry", "caption": "涨价了气鼓鼓", "keywords": "气鼓鼓 吐槽", "file": "001.png"},
				},
			})
		case "/img/1.png":
			_, _ = w.Write(img1)
		case "/img/2.png":
			_, _ = w.Write(img2)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	s := New(openTest(t), nil)
	s.client = srv.Client()
	if err := s.SaveSettings(t.Context(), Settings{Kits: []string{srv.URL + "/archive.json", srv.URL + "/dsh.json"}}); err != nil {
		t.Fatal(err)
	}
	if err := s.SyncKits(t.Context()); err != nil {
		t.Fatal(err)
	}
	list, err := s.List(t.Context())
	if err != nil || len(list) != 2 {
		t.Fatalf("应同步两套清单的表情：%+v %v", list, err)
	}
	if v, err := s.Pick(t.Context(), "开心"); err != nil || v == nil || !strings.Contains(v.Description, "大肥鱼") {
		t.Errorf("档案馆表情未命中：%+v %v", v, err)
	}
	if v, err := s.Pick(t.Context(), "生气"); err != nil || v == nil || !strings.Contains(v.Description, "涨价") {
		t.Errorf("dsh 清单表情未命中：%+v %v", v, err)
	}
}

func TestUnversionedImageReplacedAtSameURL(t *testing.T) {
	first, second := pngBytes(61), pngBytes(62)
	current, tag, asked := first, `"a"`, 0
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/archive.json" {
			_, _ = w.Write([]byte(`{"name":"示例","stickers":[{"alt":"开心","tags":["开心"],"original":"/img/1.png"}]}`))
			return
		}
		asked++
		if tag != "" {
			if r.Header.Get("If-None-Match") == tag {
				w.WriteHeader(http.StatusNotModified)
				return
			}
			w.Header().Set("ETag", tag)
		}
		_, _ = w.Write(current)
	}))
	defer srv.Close()

	s := New(openTest(t), nil)
	s.client = srv.Client()
	if err := s.SaveSettings(t.Context(), Settings{Kits: []string{srv.URL + "/archive.json"}}); err != nil {
		t.Fatal(err)
	}
	// 每一轮同步后返回唯一一张表情的内容；due 表示距上次核对已经过了一天。
	sync := func(due bool) []byte {
		t.Helper()
		if due {
			states, err := s.kitStates(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			for id, item := range states[0].Items {
				item.Checked -= int64((25 * time.Hour).Seconds())
				states[0].Items[id] = item
			}
			if err := s.db.SetSetting(t.Context(), kitsKey, states); err != nil {
				t.Fatal(err)
			}
		}
		if err := s.SyncKits(t.Context()); err != nil {
			t.Fatal(err)
		}
		list, err := s.List(t.Context())
		if err != nil || len(list) != 1 {
			t.Fatalf("应只有一张表情：%+v %v", list, err)
		}
		data, _, err := s.Image(t.Context(), list[0].ID)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	if !bytes.Equal(sync(false), first) || asked != 1 {
		t.Fatalf("第一次应下载原图，请求 %d 次", asked)
	}
	if sync(false); asked != 1 {
		t.Errorf("刚核对过的图片不应再请求，请求 %d 次", asked)
	}
	if !bytes.Equal(sync(true), first) || asked != 2 {
		t.Errorf("没有换图时应保留原图，请求 %d 次", asked)
	}
	current, tag = second, `"b"`
	if !bytes.Equal(sync(true), second) {
		t.Error("同一个地址换了图，应换成新的")
	}

	// 没有核对记录的安装也要补查一次。
	states, err := s.kitStates(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for id, item := range states[0].Items {
		item.Validator, item.Checked = "", 0
		states[0].Items[id] = item
	}
	if err := s.db.SetSetting(t.Context(), kitsKey, states); err != nil {
		t.Fatal(err)
	}
	current, tag, asked = first, `"c"`, 0
	if !bytes.Equal(sync(false), first) || asked != 1 {
		t.Errorf("没有核对记录时应重新取一次，请求 %d 次", asked)
	}
	if sync(false); asked != 1 {
		t.Errorf("补查后应回到每天一次，请求 %d 次", asked)
	}

	// 服务器不给版本时按内容比较。
	tag, asked = "", 0
	for range 2 {
		if !bytes.Equal(sync(true), first) {
			t.Error("内容没有变化时应保留原图")
		}
	}
	if asked != 2 {
		t.Errorf("每天应重新取一次，请求 %d 次", asked)
	}
	current = second
	if !bytes.Equal(sync(true), second) {
		t.Error("服务器不给版本时，换了图也应更新")
	}
}

func TestSyncGitHubRepos(t *testing.T) {
	imgHappy, imgBlush, imgFire, imgStill, imgCover := pngBytes(31), pngBytes(32), gifBytes(33), pngBytes(34), pngBytes(35)
	ghServer := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/repos/demo/astr-pack":
			_ = json.NewEncoder(w).Encode(map[string]string{"default_branch": "main"})
		case "/api/repos/demo/astr-pack/git/trees/main":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"tree": []map[string]any{
					{"path": "manifest.json", "type": "blob", "sha": "m1", "size": 100},
					{"path": "previews/cover.png", "type": "blob", "sha": "c1", "size": len(imgCover)},
					{"path": "memes/happy/001_开心.png", "type": "blob", "sha": "s1", "size": len(imgHappy)},
				},
			})
		case "/raw/demo/astr-pack/main/manifest.json":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"schema_version": 1,
				"name":           "猫猫娘表情包",
				"author":         "测试作者",
				"categories":     map[string]any{"happy": map[string]string{"description": "开心回应"}},
			})
		case "/raw/demo/astr-pack/main/memes/happy/001_开心.png":
			_, _ = w.Write(imgHappy)
		case "/api/repos/demo/chibi/git/trees/main":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"tree": []map[string]any{
					{"path": "chibi-reply-480/chibi_blush.png", "type": "blob", "sha": "b1", "size": len(imgBlush)},
					{"path": "emoji/fire/clawd_fire.gif", "type": "blob", "sha": "f1", "size": len(imgFire)},
					{"path": "emoji/fire/clawd_fire_still.png", "type": "blob", "sha": "f2", "size": len(imgStill)},
				},
			})
		case "/raw/demo/chibi/main/chibi-reply-480/chibi_blush.png":
			_, _ = w.Write(imgBlush)
		case "/raw/demo/chibi/main/emoji/fire/clawd_fire.gif":
			_, _ = w.Write(imgFire)
		case "/raw/demo/chibi/main/emoji/fire/clawd_fire_still.png":
			_, _ = w.Write(imgStill)
		default:
			http.NotFound(w, r)
		}
	}))
	defer ghServer.Close()

	s := New(openTest(t), nil)
	s.client = ghServer.Client()
	s.githubAPI = ghServer.URL + "/api"
	s.githubRaw = ghServer.URL + "/raw"

	urls := []string{
		"https://github.com/demo/astr-pack",
		"https://github.com/demo/chibi/tree/main/chibi-reply-480",
		"https://github.com/demo/chibi/tree/main/emoji",
	}
	if err := s.SaveSettings(t.Context(), Settings{Kits: urls}); err != nil {
		t.Fatal(err)
	}
	if err := s.SyncKits(t.Context()); err != nil {
		t.Fatal(err)
	}
	list, err := s.List(t.Context())
	if err != nil || len(list) != 3 {
		t.Fatalf("应跳过预览图与 _still 静态图，仅导入 3 张：%+v %v", list, err)
	}
	if v, err := s.Pick(t.Context(), "脸红"); err != nil || v == nil {
		t.Errorf("英文文件名 chibi_blush.png 应映射出脸红/害羞情绪：%+v %v", v, err)
	}
	if v, err := s.Pick(t.Context(), "着火"); err != nil || v == nil {
		t.Errorf("Clawd 动图应映射出着火/崩溃情绪：%+v %v", v, err)
	}
	kits := kitsOf(t, s)
	if kits[0].Packs[0].Title != "猫猫娘表情包" {
		t.Errorf("应读取 manifest 里的套组名：%+v", kits[0].Packs)
	}
}

func TestRemoteZipAndETag(t *testing.T) {
	zipData := makeZip(t, map[string][]byte{
		"manifest.json":              []byte(`{"name":"AI娘化合集","author":"社区作者"}`),
		"memes/happy/下班打卡.png":       pngBytes(41),
		"previews/cover.png":         pngBytes(42),
		"__MACOSX/memes/happy/x.png": pngBytes(43),
	})
	downloads := 0
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/pack.zip" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("If-None-Match") == `"v1"` {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		downloads++
		w.Header().Set("ETag", `"v1"`)
		_, _ = w.Write(zipData)
	}))
	defer srv.Close()

	s := New(openTest(t), nil)
	s.client = srv.Client()
	if err := s.SaveSettings(t.Context(), Settings{Kits: []string{srv.URL + "/pack.zip"}}); err != nil {
		t.Fatal(err)
	}
	if err := s.SyncKits(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := s.SyncKits(t.Context()); err != nil {
		t.Fatal(err)
	}
	if downloads != 1 {
		t.Errorf("命中 ETag 304 后不应重复下载压缩包，实际下载 %d 次", downloads)
	}
	list, err := s.List(t.Context())
	if err != nil || len(list) != 1 || !slices.Contains(list[0].Emotions, "开心") {
		t.Fatalf("压缩包同步结果不符：%+v %v", list, err)
	}
}

func TestInterruptedZipSyncResumes(t *testing.T) {
	temp := t.TempDir()
	t.Setenv("TMPDIR", temp)
	zipData := makeZip(t, map[string][]byte{"开心.png": pngBytes(44), "难过.png": pngBytes(45)})
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("If-None-Match") == `"v1"` {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", `"v1"`)
		_, _ = w.Write(zipData)
	}))
	defer srv.Close()

	s := New(openTest(t), nil)
	s.client = srv.Client()
	if err := s.SaveSettings(t.Context(), Settings{Kits: []string{srv.URL + "/pack.zip"}}); err != nil {
		t.Fatal(err)
	}
	// 装完第一张后写入失败，相当于中途断开。
	if _, err := s.db.Write.ExecContext(t.Context(), `CREATE TRIGGER broken BEFORE INSERT ON stickers WHEN (SELECT COUNT(*) FROM stickers) > 0 BEGIN SELECT RAISE(ABORT, '写入失败'); END`); err != nil {
		t.Fatal(err)
	}
	if err := s.SyncKits(t.Context()); err == nil {
		t.Fatal("写入失败时应返回错误")
	}
	if _, err := s.db.Write.ExecContext(t.Context(), `DROP TRIGGER broken`); err != nil {
		t.Fatal(err)
	}
	if err := s.SyncKits(t.Context()); err != nil {
		t.Fatal(err)
	}
	if list, err := s.List(t.Context()); err != nil || len(list) != 2 {
		t.Errorf("重新同步应补上剩下的一张，实际 %d 张 %v", len(list), err)
	}
	if left, err := os.ReadDir(temp); err != nil || len(left) != 0 {
		t.Errorf("临时压缩包没有删除：%v %v", left, err)
	}
}

func TestLocalZipPackLifecycle(t *testing.T) {
	s := New(openTest(t), nil)
	shared := pngBytes(51)
	zipA := makeZip(t, map[string][]byte{
		"manifest.json":         []byte(`{"name":"克劳德本地包"}`),
		"memes/shy/害羞.png":      shared,
		"memes/angry/001.png":   pngBytes(52),
		"previews/overview.png": pngBytes(53),
	})
	zipB := makeZip(t, map[string][]byte{
		"害羞副本.png": shared,
		"001.png":  pngBytes(54),
	})

	packA, added, _, err := s.ImportZip(t.Context(), "claude.zip", bytes.NewReader(zipA))
	if err != nil || packA.Title != "克劳德本地包" || added != 2 {
		t.Fatalf("导入本地包失败：%+v added=%d err=%v", packA, added, err)
	}
	packB, addedB, _, err := s.ImportZip(t.Context(), "extra.zip", bytes.NewReader(zipB))
	if err != nil || packB.Title != "extra" || addedB != 2 {
		t.Fatalf("导入第二个本地包失败：%+v added=%d err=%v", packB, addedB, err)
	}

	// 停用 packA：仅属于 packA 的“生气”停用，但 packB 共用的“害羞”仍可用。
	if err := s.SaveSettings(t.Context(), Settings{Off: []string{packA.ID}}); err != nil {
		t.Fatal(err)
	}
	if v, err := s.Pick(t.Context(), "生气"); err != nil || v != nil {
		t.Errorf("停用分组的表情不应被选中：%+v %v", v, err)
	}
	if v, err := s.Pick(t.Context(), "害羞"); err != nil || v == nil {
		t.Errorf("另一组仍启用的共用表情应可用：%+v %v", v, err)
	}

	// 删除 packA：独有的图片一起删掉，与 packB 共用的保留。
	if err := s.DeleteLocalPack(t.Context(), packA.ID); err != nil {
		t.Fatal(err)
	}
	packs, err := s.LocalPacks(t.Context())
	if err != nil || len(packs) != 1 || packs[0].ID != packB.ID {
		t.Fatalf("删除后本地分组不符：%+v %v", packs, err)
	}
	list, err := s.List(t.Context())
	if err != nil || len(list) != 2 {
		t.Fatalf("删除后剩余表情数应为 2（共用图 + packB 独有图）：%+v %v", list, err)
	}
	// 无文件名情绪词的 001.png 应进入待审核。
	pending := 0
	for _, st := range list {
		if st.Status == StatusPending {
			pending++
		}
	}
	if pending != 1 {
		t.Errorf("纯数字文件名且无分类目录的表情应进入待审核，实际 pending=%d", pending)
	}
}

func TestPersonaScopedStickersAndAutoKit(t *testing.T) {
	s := New(openTest(t), nil)
	zipClaude := makeZip(t, map[string][]byte{
		"manifest.json":        []byte(`{"name":"克劳德专属"}`),
		"memes/happy/优雅微笑.png": pngBytes(61),
	})
	zipWhale := makeZip(t, map[string][]byte{
		"manifest.json":        []byte(`{"name":"大肥鱼专属"}`),
		"memes/happy/大口干饭.png": pngBytes(62),
	})
	packClaude, _, _, err := s.ImportZip(t.Context(), "claude.zip", bytes.NewReader(zipClaude))
	if err != nil {
		t.Fatal(err)
	}
	packWhale, _, _, err := s.ImportZip(t.Context(), "whale.zip", bytes.NewReader(zipWhale))
	if err != nil {
		t.Fatal(err)
	}

	pClaude := persona.Persona{ID: "c", Name: "克劳德", StickerGroups: []string{packClaude.ID}}
	pWhale := persona.Persona{ID: "w", Name: "大肥鱼", StickerGroups: []string{packWhale.ID}}

	gotC, err := s.PickFor(t.Context(), pClaude, "开心")
	if err != nil || gotC == nil || !strings.Contains(gotC.Description, "优雅微笑") {
		t.Fatalf("克劳德人设应只选自己的表情：%+v %v", gotC, err)
	}
	gotW, err := s.PickFor(t.Context(), pWhale, "开心")
	if err != nil || gotW == nil || !strings.Contains(gotW.Description, "大口干饭") {
		t.Fatalf("大肥鱼人设应只选自己的表情：%+v %v", gotW, err)
	}

	// EnsurePersonaKit 自动登记默认在线套组；管理员移除后不再自动装回。
	kitURL := "https://example.com/claude/kit.json"
	pWithKit := persona.Persona{ID: "k", Name: "克劳德", StickerGroups: []string{kitURL + "#chibi"}}
	if err := s.EnsurePersonaKit(t.Context(), pWithKit); err != nil {
		t.Fatal(err)
	}
	if cfg, err := s.Settings(t.Context()); err != nil || !slices.Contains(cfg.Kits, kitURL) {
		t.Fatalf("切到带默认套组的人设应自动登记套组：%+v %v", cfg, err)
	}
	if err := s.SaveSettings(t.Context(), Settings{Kits: []string{}}); err != nil {
		t.Fatal(err)
	}
	if err := s.EnsurePersonaKit(t.Context(), pWithKit); err != nil {
		t.Fatal(err)
	}
	if cfg, err := s.Settings(t.Context()); err != nil || len(cfg.Kits) != 0 {
		t.Fatalf("管理员手动移除过的套组不应再自动装回：%+v %v", cfg, err)
	}
}

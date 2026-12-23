package app

import (
	"archive/tar"
	"compress/gzip"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/store"
)

func TestTraces(t *testing.T) {
	h := newHarness(t)
	alice := h.user("alice")
	ask := func() string {
		t.Helper()
		h.model.script(reply{tools: []toolUse{{"mofu_search", `{"query":"虎尾兰"}`}}}, reply{text: "很好养"})
		return last(t, alice.say("", "虎尾兰好养吗", nil), assistant.EventDone).Text
	}
	traces := func() []assistant.Trace {
		t.Helper()
		list, err := h.app.Assistant.Traces(t.Context(), h.siteID)
		if err != nil {
			t.Fatal(err)
		}
		return list
	}
	ask()
	if n := len(traces()); n != 0 {
		t.Fatalf("默认不应记录：%d", n)
	}
	config, err := h.app.Assistant.Settings.Get(t.Context(), h.siteID)
	if err != nil {
		t.Fatal(err)
	}
	config.Trace = true
	if err := h.app.Assistant.Settings.Save(t.Context(), h.siteID, config); err != nil {
		t.Fatal(err)
	}
	ask()
	var list []assistant.Trace
	h.eventually("记录回答过程", func() bool { list = traces(); return len(list) == 1 })
	if got := list[0]; got.Question != "虎尾兰好养吗" || got.Reply != "很好养" || got.Tokens != 220 || got.Steps != nil || got.System != "" {
		t.Fatalf("列表内容不符：%+v", got)
	}
	full, err := h.app.Assistant.Trace(t.Context(), h.siteID, list[0].ID)
	if err != nil || len(full.Steps) != 3 || full.Steps[1].Name != "mofu_search" || !strings.Contains(full.Steps[1].Output, "虎尾兰") || full.System == "" {
		t.Fatalf("过程不完整：%+v %v", full, err)
	}
	if strings.Contains(full.System+full.Prompt+full.Steps[1].Input, "eyJ") {
		t.Error("过程中不应出现身份令牌")
	}
	conversations, err := h.app.Assistant.Conversations(t.Context(), h.siteID, "user:alice")
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range conversations {
		alice.request("DELETE", "/conversations/"+c.ID, nil)
	}
	if n := len(traces()); n != 0 {
		t.Fatalf("删除对话后仍有记录：%d", n)
	}
}

func TestBackupCanBeRestored(t *testing.T) {
	h := newHarness(t)
	if err := os.MkdirAll(filepath.Join(h.dataDir, "plugin-data/x"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(h.dataDir, "plugin-data/x/note"), []byte("内容"), 0o600); err != nil {
		t.Fatal(err)
	}
	var status struct {
		Bytes    int64      `json:"bytes"`
		BackupAt *time.Time `json:"backup_at"`
	}
	if h.admin("GET", "status", nil, &status); status.Bytes == 0 || status.BackupAt != nil {
		t.Fatalf("还没有备份过：%+v", status)
	}
	req, _ := http.NewRequestWithContext(t.Context(), http.MethodGet, h.url+"/v1/admin/backup", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("没有凭据时不能下载：%d", resp.StatusCode)
	}
	req.Header.Set("Authorization", "Bearer "+adminToken)
	if resp, err = http.DefaultClient.Do(req); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	zip, err := gzip.NewReader(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	target, names := t.TempDir(), []string{}
	for r := tar.NewReader(zip); ; {
		entry, err := r.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		names = append(names, entry.Name)
		raw, err := io.ReadAll(r)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(target, filepath.Base(entry.Name)), raw, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := io.Copy(io.Discard, resp.Body); err != nil {
		t.Fatal(err)
	}
	if h.admin("GET", "status", nil, &status); status.BackupAt == nil || time.Since(*status.BackupAt) > time.Minute {
		t.Fatalf("应记录备份时间：%+v", status)
	}
	if len(names) != 2 || names[0] != "mofubot.db" || names[1] != "plugin-data/x/note" {
		t.Fatalf("备份内容不符：%v", names)
	}
	db, err := store.Open(t.Context(), filepath.Join(target, "mofubot.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	var documents int
	if err := db.Read.QueryRowContext(t.Context(), `SELECT count(*) FROM documents`).Scan(&documents); err != nil || documents == 0 {
		t.Fatalf("恢复后没有内容：%d %v", documents, err)
	}
	if left, _ := filepath.Glob(filepath.Join(h.dataDir, "backup-*")); len(left) != 0 {
		t.Fatalf("临时文件没有清理：%v", left)
	}
}

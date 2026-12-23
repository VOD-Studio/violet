package models

import (
	"path/filepath"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/store"
)

func TestUntouchedUntilAnAdministratorChoosesModels(t *testing.T) {
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	box, err := secret.NewBox(make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	s := NewService(db, box)
	check := func(want bool, why string) {
		t.Helper()
		if got, err := s.Untouched(t.Context()); err != nil || got != want {
			t.Fatalf("%s：得到 %v %v", why, got, err)
		}
	}
	check(true, "刚安装")
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: "https://llm.test/v1"})
	if err != nil {
		t.Fatal(err)
	}
	check(false, "已有来源")
	if err := s.DeleteProvider(t.Context(), p.ID); err != nil {
		t.Fatal(err)
	}
	check(true, "来源在指定对话模型之前就删掉了")
	if err := s.SetRoute(t.Context(), TaskChat, nil); err != nil {
		t.Fatal(err)
	}
	check(false, "管理员清空过对话模型")
}

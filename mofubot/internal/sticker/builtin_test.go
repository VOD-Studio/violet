package sticker

import (
	"testing"

	"github.com/VOD-Studio/mofubot/internal/store"
)

func TestInstallBuiltin(t *testing.T) {
	db, err := store.Open(t.Context(), t.TempDir()+"/test.db")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	s := New(db, nil)
	install := func() []Sticker {
		if err := s.InstallBuiltin(t.Context()); err != nil {
			t.Fatal(err)
		}
		list, err := s.List(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		return list
	}
	files, err := builtin.ReadDir("builtin")
	if err != nil {
		t.Fatal(err)
	}
	list := install()
	if len(list) != len(files)-1 {
		t.Fatalf("清单与图片数量不一致：%d 张图片，装入 %d 张", len(files)-1, len(list))
	}
	for _, v := range list {
		if v.Status != StatusApproved || len(v.Emotions) == 0 || v.Description == "" || v.Mime != "image/webp" {
			t.Errorf("内置表情应直接可用：%+v", v)
		}
	}
	if v, err := s.Pick(t.Context(), "饿"); err != nil || v == nil {
		t.Errorf("没有按情绪选中内置表情：%+v %v", v, err)
	}

	if err := s.Delete(t.Context(), list[0].ID); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveSettings(t.Context(), Settings{Collect: true}); err != nil {
		t.Fatal(err)
	}
	if got := len(install()); got != len(list)-1 {
		t.Errorf("删除的内置表情不应恢复，其余不应被淘汰：%d", got)
	}
}

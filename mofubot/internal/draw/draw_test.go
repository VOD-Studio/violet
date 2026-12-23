package draw

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/store"
)

// 正在生成的图片还没有用量记录，也要占用当天的名额。
func TestReserveCountsPicturesInProgress(t *testing.T) {
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	box, err := secret.NewBox(make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	s := &Service{Models: models.NewService(db, box)}
	reserve := func(site string, want bool) func() {
		t.Helper()
		release, ok, err := s.reserve(t.Context(), site, 1, time.Now())
		if err != nil || ok != want {
			t.Fatalf("得到 %v %v，应为 %v", ok, err, want)
		}
		return release
	}
	release := reserve("a", true)
	reserve("a", false)
	reserve("b", true)
	release()
	reserve("a", true)
}

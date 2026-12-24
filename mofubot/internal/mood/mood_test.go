package mood

import (
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/store"
)

func TestMood(t *testing.T) {
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "a.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	s := &Service{DB: db}
	ctx, site := t.Context(), Key("s1", "g", false)
	p := persona.Persona{ID: "a", States: []string{"犯困"}, StateChance: 1}
	if line := s.Line(ctx, site, p); !strings.Contains(line, "犯困") || !strings.Contains(line, "很强烈") {
		t.Fatalf("拉满时应一直有心情，并且很明显：%q", line)
	}
	s.Set(ctx, site, p, "被夸了，有点得意")
	private := Key("s1", "d", true)
	s.Set(ctx, private, p, "替朋友难过")
	if m := s.Current(ctx, site, p); m.Text != "被夸了，有点得意" {
		t.Errorf("私聊里的心情不应影响别处：%+v", m)
	}

	again := &Service{DB: db}
	if m := again.Current(ctx, site, p); m.Text != "被夸了，有点得意" {
		t.Errorf("重启后应记得：%+v", m)
	}
	if m := again.Current(ctx, private, p); m.Text != "犯困" {
		t.Errorf("私聊里的心情不应保存：%+v", m)
	}
	other := p
	other.ID = "b"
	if m := s.Current(ctx, site, other); m.Text != "犯困" {
		t.Errorf("换人设后不应沿用：%+v", m)
	}
	s.moods[site] = Mood{Text: "生气", At: time.Now().Add(-lasts), Persona: p.ID}
	if m := s.Current(ctx, site, p); m.Text != "犯困" {
		t.Errorf("过一阵子应平复：%+v", m)
	}
	p.StateChance = 0
	s.Set(ctx, site, p, "生气")
	if line := s.Line(ctx, site, p); line != "" {
		t.Errorf("起伏为 0 时应一直平静：%q", line)
	}
}

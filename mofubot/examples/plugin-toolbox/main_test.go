package main

import (
	"os"
	"path/filepath"
	"regexp"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/sdk/plugin"
)

func newToolbox(t *testing.T, dir string) *toolbox {
	t.Helper()
	b := &toolbox{}
	config := map[string]any{"sides": 6.0, "fortunes": "大吉，中吉，小吉，末吉，平，凶，大凶", "zone": 8.0}
	if err := b.init(t.Context(), nil, plugin.InitializeParams{Config: config, DataDir: dir}); err != nil {
		t.Fatal(err)
	}
	return b
}

func TestDice(t *testing.T) {
	b := newToolbox(t, t.TempDir())
	for args, want := range map[string]string{
		"":         `^点数 \d，合计 \d$`,
		"2d20":     `^点数 \d+、\d+，合计 \d+$`,
		"d20+3":    `^点数 \d+，加值 \+3，合计 \d+$`,
		"1D6 - 10": `^点数 \d，加值 -10，合计 -\d$`,
	} {
		if got, err := b.dice(t.Context(), args, plugin.Scope{}); err != nil || !regexp.MustCompile(want).MatchString(got.Text) {
			t.Errorf("%q：%q %v", args, got.Text, err)
		}
	}
	for _, args := range []string{"两个", "2d", "21d6", "1d1", "2d6+"} {
		if got, err := b.dice(t.Context(), args, plugin.Scope{}); err == nil {
			t.Errorf("%q 不应接受：%q", args, got.Text)
		}
	}
}

func TestFortuneStaysForTheDay(t *testing.T) {
	b := newToolbox(t, t.TempDir())
	now := time.Date(2026, 1, 1, 16, 0, 0, 0, time.UTC) // 东八区的一月二日零点
	who := plugin.Scope{SiteID: "s", Speaker: "user:1"}
	for h := range 24 {
		if got, want := b.fortune(who, now.Add(time.Duration(h)*time.Hour)), b.fortune(who, now); got != want {
			t.Fatalf("同一天的签变了：%s %s", got, want)
		}
	}
	seen := map[string]bool{}
	for d := range 60 {
		seen[b.fortune(who, now.AddDate(0, 0, d))] = true
	}
	if len(seen) != len(b.fortunes) {
		t.Errorf("换一天应能抽到别的签：%v", seen)
	}
}

func TestNotesSurviveRestart(t *testing.T) {
	dir, who := t.TempDir(), plugin.Scope{SiteID: "s", Speaker: "user:1"}
	if _, err := newToolbox(t, dir).memo(t.Context(), "周六浇水", who); err != nil {
		t.Fatal(err)
	}
	if got, err := newToolbox(t, dir).memo(t.Context(), "", who); err != nil || got.Text != "1. 周六浇水" {
		t.Fatalf("重启后应还在：%q %v", got.Text, err)
	}
	if files, _ := filepath.Glob(filepath.Join(dir, "*")); len(files) != 1 {
		t.Errorf("不应留下临时文件：%v", files)
	}
	if info, err := os.Stat(filepath.Join(dir, "notes.json")); err != nil || info.Mode().Perm() != 0o600 {
		t.Errorf("备忘只能自己读：%v %v", info, err)
	}
}

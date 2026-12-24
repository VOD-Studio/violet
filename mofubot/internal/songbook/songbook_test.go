package songbook

import (
	"errors"
	"path/filepath"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/store"
)

func TestGuess(t *testing.T) {
	for file, want := range map[string][2]string{
		"晴天.mp3":              {"晴天", ""},
		"晴天（抖音版）.mp3":         {"晴天", "抖音版"},
		"周某 - 晴天 (抖音版).mp3":   {"晴天", "抖音版"},
		"晴天 [DJ 版].wav":       {"晴天", "DJ 版"},
		`C:\音乐\《晴天》【副歌】.mp3`:  {"晴天", "副歌"},
		"Jingle Bells.v2.mp3": {"Jingle Bells.v2", ""},
		"a/b/雨-爱.mp3":         {"雨-爱", ""},
		".mp3":                {"没有名字的歌", ""},
		"":                    {"没有名字的歌", ""},
	} {
		if title, version := guess(file); title != want[0] || version != want[1] {
			t.Errorf("%q：%q %q", file, title, version)
		}
	}
}

func TestSniff(t *testing.T) {
	for data, want := range map[string]string{
		"ID3\x04\x00\x00":                  "audio/mpeg",
		"\xff\xfb\x90\x64\x00":             "audio/mpeg",
		"\xff\xf3\x44\xc4\x00":             "audio/mpeg",
		"RIFF\x00\x00\x00\x00WAVEfmt ":     "audio/wav",
		"\xff\xf1\x50\x80\x00":             "", // AAC
		"\xff\xd8\xff\xe0\x00\x10JFIF\x00": "",
		"OggS\x00\x02":                     "",
		"<html>":                           "",
		"":                                 "",
	} {
		if got := sniff([]byte(data)); got != want {
			t.Errorf("%q：%q，应为 %q", data, got, want)
		}
	}
}

func TestMatch(t *testing.T) {
	list := []Song{
		{ID: "原", Title: "晴天", Version: "原版"},
		{ID: "抖", Title: "晴天", Version: "抖音版"},
		{ID: "雨", Title: "雨爱", Names: []string{"Rain Love"}},
		{ID: "花", Title: "花海（现场）"},
	}
	for _, c := range []struct{ title, version, want string }{
		{"晴天", "", "原"},
		{"《晴天》", "抖音版", "抖"},
		{"晴天", "抖音", "抖"},
		{"晴天抖音版", "", "抖"},
		{"抖音版晴天", "", "抖"},
		{"晴天（抖音版）", "抖音版", "抖"},
		{"晴天", "DJ", "原"},
		{"rain love", "", "雨"},
		{"花海 现场", "", "花"},
		{"晴", "", ""},
		{"稻香", "", ""},
		{"", "抖音版", ""},
	} {
		got := ""
		if v, _ := Match(list, c.title, c.version); v != nil {
			got = v.ID
		}
		if got != c.want {
			t.Errorf("%s %s：%q，应为 %q", c.title, c.version, got, c.want)
		}
	}
	if _, near := Match(list, "雨爱的故事", ""); len(near) != 1 || near[0].ID != "雨" {
		t.Errorf("应找出名字相近的：%+v", near)
	}
	if list[0].Is("抖音版") || !list[1].Is("抖音") || !list[2].Is("") || list[2].Is("原版") {
		t.Error("版本判断不对")
	}
}

func TestService(t *testing.T) {
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "mofubot.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	s := &Service{DB: db}
	if _, _, err := s.Add(t.Context(), "晴天.mp3", []byte("<html>")); !errors.Is(err, ErrInvalid) {
		t.Errorf("应拒绝不是音频的文件：%v", err)
	}
	if _, _, err := s.Add(t.Context(), "晴天.mp3", append([]byte("ID3"), make([]byte, MaxSize)...)); !errors.Is(err, ErrInvalid) {
		t.Errorf("应拒绝过大的文件：%v", err)
	}
	song, created, err := s.Add(t.Context(), "晴天（抖音版）.mp3", []byte("ID3\x04一"))
	if err != nil || !created || song.Label() != "《晴天》（抖音版）" || !song.Enabled {
		t.Fatalf("%+v %v %v", song, created, err)
	}
	if same, created, err := s.Add(t.Context(), "别的名字.mp3", []byte("ID3\x04一")); err != nil || created || same.ID != song.ID || same.Title != "晴天" {
		t.Errorf("同一个文件不应加两次：%+v %v %v", same, created, err)
	}

	edit := *song
	edit.Title, edit.Names, edit.Persona = " 《晴天》 ", []string{"Sunny", " Sunny", ""}, "p1"
	if song, err = s.Save(t.Context(), song.ID, edit); err != nil || song.Title != "晴天" || len(song.Names) != 1 {
		t.Fatalf("%+v %v", song, err)
	}
	edit.Title = "《》"
	if _, err := s.Save(t.Context(), song.ID, edit); !errors.Is(err, ErrInvalid) {
		t.Errorf("没有歌名应报错：%v", err)
	}
	if _, err := s.Save(t.Context(), "没有", *song); !errors.Is(err, store.ErrNotFound) {
		t.Error(err)
	}
	count := func(persona string) int {
		list, err := s.For(t.Context(), persona)
		if err != nil {
			t.Fatal(err)
		}
		return len(list)
	}
	if count("p1") != 1 || count("p2") != 0 {
		t.Error("只有唱这首歌的人设能用它")
	}
	song.Enabled = false
	if _, err := s.Save(t.Context(), song.ID, *song); err != nil || count("p1") != 0 {
		t.Errorf("停用的歌不应出现：%v", err)
	}
	if data, mime, err := s.Audio(t.Context(), song.ID); err != nil || mime != "audio/mpeg" || string(data) != "ID3\x04一" {
		t.Errorf("%q %s %v", data, mime, err)
	}
	if err := s.Delete(t.Context(), song.ID); err != nil {
		t.Error(err)
	}
	if _, _, err := s.Audio(t.Context(), song.ID); !errors.Is(err, store.ErrNotFound) {
		t.Error(err)
	}
}

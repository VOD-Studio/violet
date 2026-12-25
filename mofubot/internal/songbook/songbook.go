// Package songbook 保存管理员上传的歌曲成品，有人点到时直接发出去。
package songbook

import (
	"bytes"
	"cmp"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/store"
)

// MaxSize 是一首歌的大小上限，与语音消息相同。
const MaxSize = llm.MaxSound

const maxName, maxNames = 60, 10

// ErrInvalid 表示歌曲不合法。
var ErrInvalid = errors.New("歌曲无效")

// Song 是歌单里的一首歌。
type Song struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Version string `json:"version"`
	// Names 是歌名的别的叫法。
	Names []string `json:"names"`
	// Persona 是用哪个人设的声音唱的，为空时谁都能用。
	Persona   string    `json:"persona"`
	Enabled   bool      `json:"enabled"`
	Uses      int       `json:"uses"`
	Size      int64     `json:"size"`
	CreatedAt time.Time `json:"created_at"`
}

// Label 返回带版本的歌名，例如“《晴天》（抖音版）”。
func (s Song) Label() string {
	if s.Version == "" {
		return "《" + s.Title + "》"
	}
	return "《" + s.Title + "》（" + s.Version + "）"
}

// Service 管理歌单。
type Service struct{ DB *store.DB }

func scan(r *sql.Rows) (v Song, err error) {
	var names string
	var created int64
	if err = r.Scan(&v.ID, &v.Title, &v.Version, &names, &v.Persona, &v.Enabled, &v.Uses, &v.Size, &created); err != nil {
		return v, err
	}
	v.CreatedAt = time.Unix(created, 0)
	return v, json.Unmarshal([]byte(names), &v.Names)
}

// List 返回全部歌曲，先加的在前。
func (s *Service) List(ctx context.Context) ([]Song, error) {
	return store.Query(ctx, s.DB.Read, scan, `SELECT id, title, version, names, persona, enabled, uses, length(data), created_at FROM songs ORDER BY rowid`)
}

// For 返回这个人设能唱的歌曲。
func (s *Service) For(ctx context.Context, persona string) ([]Song, error) {
	list, err := s.List(ctx)
	return slices.DeleteFunc(list, func(v Song) bool { return !v.Enabled || v.Persona != "" && v.Persona != persona }), err
}

func (s *Service) get(ctx context.Context, id string) (*Song, error) {
	list, err := s.List(ctx)
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(list, func(v Song) bool { return v.ID == id })
	if i < 0 {
		return nil, store.ErrNotFound
	}
	return &list[i], nil
}

// Audio 返回歌曲的声音。
func (s *Service) Audio(ctx context.Context, id string) (data []byte, mime string, err error) {
	err = s.DB.Read.QueryRowContext(ctx, `SELECT data, mime FROM songs WHERE id = ?`, id).Scan(&data, &mime)
	if errors.Is(err, sql.ErrNoRows) {
		err = store.ErrNotFound
	}
	return data, mime, err
}

// Add 保存一首歌，歌名和版本先从文件名里猜。已经有同一个文件时返回原来的。
func (s *Service) Add(ctx context.Context, file string, data []byte) (*Song, bool, error) {
	mime, err := Check(data)
	if err != nil {
		return nil, false, err
	}
	sum := sha256.Sum256(data)
	hash, id := hex.EncodeToString(sum[:]), store.NewID("song")
	title, version := Guess(file)
	res, err := s.DB.Write.ExecContext(ctx, `INSERT INTO songs (id, hash, title, version, created_at, mime, data) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (hash) DO NOTHING`,
		id, hash, title, version, time.Now().Unix(), mime, data)
	if err != nil {
		return nil, false, err
	}
	n, err := res.RowsAffected()
	if err == nil && n == 0 {
		err = s.DB.Read.QueryRowContext(ctx, `SELECT id FROM songs WHERE hash = ?`, hash).Scan(&id)
	}
	if err != nil {
		return nil, false, err
	}
	v, err := s.get(ctx, id)
	return v, n > 0, err
}

// Save 修改歌曲的说明。
func (s *Service) Save(ctx context.Context, id string, v Song) (*Song, error) {
	v.Title, v.Version = clean(v.Title), clean(v.Version)
	if v.Title == "" {
		return nil, fmt.Errorf("%w: 要写歌名", ErrInvalid)
	}
	names := []string{}
	for _, name := range v.Names {
		if name = clean(name); name != "" && !slices.Contains(names, name) {
			names = append(names, name)
		}
	}
	if len(names) > maxNames || slices.ContainsFunc(append([]string{v.Title, v.Version}, names...), func(t string) bool { return utf8.RuneCountInString(t) > maxName }) {
		return nil, fmt.Errorf("%w: 名称太长或太多", ErrInvalid)
	}
	raw, err := json.Marshal(names)
	if err != nil {
		return nil, err
	}
	if err := store.MustAffect(s.DB.Write.ExecContext(ctx, `UPDATE songs SET title = ?, version = ?, names = ?, persona = ?, enabled = ? WHERE id = ?`,
		v.Title, v.Version, string(raw), v.Persona, v.Enabled, id)); err != nil {
		return nil, err
	}
	return s.get(ctx, id)
}

// Delete 删除一首歌。
func (s *Service) Delete(ctx context.Context, id string) error {
	return store.MustAffect(s.DB.Write.ExecContext(ctx, `DELETE FROM songs WHERE id = ?`, id))
}

// Used 记录唱过一次。
func (s *Service) Used(ctx context.Context, id string) error {
	_, err := s.DB.Write.ExecContext(ctx, `UPDATE songs SET uses = uses + 1, used_at = ? WHERE id = ?`, time.Now().Unix(), id)
	return err
}

// Is 判断是不是对方要的版本，没有指定时都算。
func (s Song) Is(version string) bool {
	own, version := fold(s.Version), fold(version)
	return version == "" || own != "" && (strings.Contains(own, version) || strings.Contains(version, own))
}

// Match 在歌单里找对方点的歌，版本可以单独给，也可以写在歌名里。没有这个版本时返回最早加的一首。
// 歌名对不上时返回名字相近的歌。
func Match(list []Song, title, version string) (*Song, []Song) {
	wanted := fold(title)
	if wanted == "" {
		return nil, nil
	}
	var named, near []Song
	for _, v := range list {
		own, same, similar := fold(v.Version), false, false
		for _, name := range append([]string{v.Title}, v.Names...) {
			if name = fold(name); name == "" {
				continue
			}
			if own != "" && (name+own == wanted || own+name == wanted) {
				return &v, nil
			}
			same = same || name == wanted
			similar = similar || strings.Contains(name, wanted) || strings.Contains(wanted, name)
		}
		if same {
			named = append(named, v)
		} else if similar {
			near = append(near, v)
		}
	}
	if len(named) == 0 {
		return nil, near
	}
	return &named[max(slices.IndexFunc(named, func(v Song) bool { return v.Is(version) }), 0)], nil
}

// fold 去掉书名号、空格、标点和大小写的差别。
func fold(text string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return unicode.ToLower(r)
		}
		return -1
	}, text)
}

func clean(text string) string {
	return strings.TrimSpace(strings.Trim(strings.Join(strings.Fields(text), " "), "《》"))
}

// labelled 匹配结尾括号里的版本，例如“晴天（抖音版）”“晴天 [DJ]”。
var labelled = regexp.MustCompile(`^(.+?)\s*[（(\[【]([^（()）\[\]【】]+)[)）\]】]$`)

// Guess 从文件名里猜歌名和版本，“歌手 - 歌名”取后面一段。
func Guess(file string) (title, version string) {
	file = path.Base(strings.ReplaceAll(file, `\`, "/"))
	title = strings.TrimSpace(strings.TrimSuffix(file, path.Ext(file)))
	if m := labelled.FindStringSubmatch(title); m != nil {
		title, version = m[1], clean(m[2])
	}
	if i := strings.LastIndex(title, " - "); i >= 0 {
		title = title[i+3:]
	}
	return cmp.Or(Name(title), "没有名字的歌"), Name(version)
}

// Name 整理歌名或版本，去掉书名号，太长时截断。
func Name(text string) string {
	runes := []rune(clean(text))
	return string(runes[:min(len(runes), maxName)])
}

// Check 检查声音能不能放进歌单，返回按内容判断的格式。
func Check(data []byte) (mime string, err error) {
	switch mime = sniff(data); {
	case mime == "":
		return "", fmt.Errorf("%w: 只支持 MP3 和 WAV", ErrInvalid)
	case len(data) > MaxSize:
		return "", fmt.Errorf("%w: 一首歌不能超过 %d MB", ErrInvalid, MaxSize>>20)
	}
	return mime, nil
}

// sniff 按内容判断音频格式，不是 MP3 或 WAV 时为空。
func sniff(data []byte) string {
	switch {
	case len(data) > 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WAVE":
		return "audio/wav"
	case bytes.HasPrefix(data, []byte("ID3")):
		return "audio/mpeg"
	// MPEG 第三层的帧头：同步字、层、码率和采样率都要合法。
	case len(data) > 4 && data[0] == 0xff && data[1]&0xe0 == 0xe0 && data[1]&0x18 != 0x08 && data[1]&0x06 == 0x02 && data[2]>>4 != 0xf && data[2]&0x0c != 0x0c:
		return "audio/mpeg"
	}
	return ""
}

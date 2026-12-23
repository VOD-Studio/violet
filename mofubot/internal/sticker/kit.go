package sticker

import (
	"context"
	"crypto/sha1" // #nosec G505 -- 只用于核对套组清单给出的文件指纹
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/store"
)

// 在线套组由作者自己托管，格式为 sticker-kit/1：
// 设置里的地址是说明文件，记录署名与每张图的用途；
// 同一网站的 /api/kit/<名称> 是图片清单，记录文件位置与指纹。

// SourceKit 表示来自在线套组。
const SourceKit = "kit"

const (
	kitSchema  = "sticker-kit/1"
	kitKey     = "sticker_kit"
	maxKitFile = 8 << 20
	// maxKitImage 比上传的上限宽，动图套组里有不少超过 2 MB 的。
	maxKitImage = 6 << 20
)

var kitName = regexp.MustCompile(`^[\w-]+$`)

// errSkip 表示单张图片不可用，不影响其余图片。
var errSkip = errors.New("图片不可用")

// kitState 是套组的安装记录。
type kitState struct {
	URL    string             `json:"url"`
	Credit *assistant.Source  `json:"credit,omitempty"`
	Items  map[string]kitItem `json:"items"`
}

type kitItem struct {
	Hash    string `json:"hash"`
	Sticker string `json:"sticker"`
}

// KitStatus 是在线套组的同步情况。
type KitStatus struct {
	Credit  *assistant.Source `json:"credit,omitempty"`
	Total   int               `json:"total"`
	Done    int               `json:"done"`
	Syncing bool              `json:"syncing"`
	Error   string            `json:"error,omitempty"`
}

type kitMeta struct {
	Schema      string `json:"schema"`
	Kit         string `json:"kit"`
	Attribution struct {
		Author string `json:"author"`
		Links  []struct {
			URL string `json:"url"`
		} `json:"links"`
	} `json:"attribution"`
	Stickers []struct {
		ID      string   `json:"id"`
		Text    string   `json:"text"`
		Emotion string   `json:"emotion"`
		Tags    []string `json:"tags"`
		Desc    string   `json:"desc"`
		Dir     string   `json:"dir"`
	} `json:"stickers"`
}

type kitManifest struct {
	GIFBase string `json:"gif_base"`
	Items   []struct {
		ID   string `json:"id"`
		Pack string `json:"pack"`
		File string `json:"file"`
		Hash string `json:"hash"`
		Size int64  `json:"bytes"`
	} `json:"items"`
}

// Run 装入内置表情，并持续同步在线套组，直到 ctx 取消。
func (s *Service) Run(ctx context.Context) {
	if err := s.InstallBuiltin(ctx); err != nil && ctx.Err() == nil {
		slog.Error("添加内置表情失败", "error", err)
	}
	for {
		wait := 24 * time.Hour
		if err := s.SyncKit(ctx); err != nil && ctx.Err() == nil {
			slog.Warn("同步在线表情套组失败，稍后重试", "error", err)
			wait = 10 * time.Minute
		}
		select {
		case <-ctx.Done():
			return
		case <-s.kick:
		case <-time.After(wait):
		}
	}
}

// KitStatus 返回最近一次同步的情况。
func (s *Service) KitStatus() KitStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status
}

func (s *Service) report(update func(*KitStatus)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	update(&s.status)
}

func validKit(raw string) error {
	if raw == "" {
		return nil
	}
	if u, err := url.Parse(raw); err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil {
		return fmt.Errorf("%w: 套组地址必须以 https:// 开头", ErrInvalid)
	}
	return nil
}

// SyncKit 让表情库与设置里的在线套组一致：下载新增和更新的图片，移除作者撤下的图片。
// 管理员删除或拒绝过的表情保持原样；换掉或清空套组地址时移除原套组的全部表情。
func (s *Service) SyncKit(ctx context.Context) (err error) {
	config, err := s.Settings(ctx)
	if err != nil {
		return err
	}
	state := kitState{}
	if err := s.db.Setting(ctx, kitKey, &state); err != nil {
		return err
	}
	if state.URL != config.Kit {
		if _, err := s.db.Write.ExecContext(ctx, `DELETE FROM stickers WHERE source = ?`, SourceKit); err != nil {
			return err
		}
		state = kitState{URL: config.Kit}
		if err := s.db.SetSetting(ctx, kitKey, state); err != nil {
			return err
		}
	}
	s.report(func(v *KitStatus) { *v = KitStatus{Credit: state.Credit, Syncing: config.Kit != ""} })
	if config.Kit == "" {
		return nil
	}
	defer func() {
		s.report(func(v *KitStatus) {
			v.Syncing = false
			if err != nil {
				v.Error = err.Error()
			}
		})
	}()
	return s.syncKit(ctx, config.Kit, &state)
}

func (s *Service) syncKit(ctx context.Context, address string, state *kitState) error {
	if err := validKit(address); err != nil {
		return err
	}
	base, err := url.Parse(address)
	if err != nil {
		return err
	}
	var meta kitMeta
	if err := s.kitJSON(ctx, address, &meta); err != nil {
		return err
	}
	if meta.Schema != kitSchema || !kitName.MatchString(meta.Kit) {
		return fmt.Errorf("%w: 地址不是 %s 套组", ErrInvalid, kitSchema)
	}
	origin := &url.URL{Scheme: base.Scheme, Host: base.Host}
	var manifest kitManifest
	if err := s.kitJSON(ctx, origin.JoinPath("api/kit", meta.Kit).String(), &manifest); err != nil {
		return err
	}
	if len(manifest.Items) == 0 {
		return errors.New("套组清单是空的")
	}
	state.Credit = &assistant.Source{Title: clip(meta.Attribution.Author, 60), URL: origin.String()}
	if state.Items == nil {
		state.Items = map[string]kitItem{}
	}
	for _, link := range meta.Attribution.Links {
		if u, err := url.Parse(link.URL); err == nil && u.Scheme == "https" {
			state.Credit.URL = link.URL
			break
		}
	}
	if err := s.db.SetSetting(ctx, kitKey, state); err != nil {
		return err
	}
	s.report(func(v *KitStatus) { v.Credit, v.Total = state.Credit, len(manifest.Items) })

	known := map[string]int{}
	for i, v := range meta.Stickers {
		known[v.ID] = i
	}
	listed := map[string]bool{}
	for _, item := range manifest.Items {
		listed[item.ID] = true
		i, ok := known[item.ID]
		old, installed := state.Items[item.ID]
		if !ok || installed && old.Hash == item.Hash {
			s.report(func(v *KitStatus) { v.Done++ })
			continue
		}
		about := meta.Stickers[i]
		wanted := Sticker{Description: about.Desc, Emotions: append([]string{about.Emotion}, about.Tags...), Status: StatusApproved}
		if about.Text != "" {
			wanted.Description += "，配字“" + about.Text + "”"
		}
		// 两个角色的互动图单独发出容易误解，嘲讽对方的不适合直接发给访客。
		if about.Dir != "" || about.Emotion == "嘲讽" {
			wanted.Status, wanted.Note = StatusPending, "套组里的互动或嘲讽表情，确认合适后再使用"
		}
		picture := origin.JoinPath(manifest.GIFBase, url.PathEscape(item.Pack), url.PathEscape(item.File))
		picture.RawQuery = url.Values{"h": {item.Hash}}.Encode()
		if item.Size > maxKitImage {
			slog.Warn("跳过套组中过大的表情", "id", item.ID, "bytes", item.Size)
			continue
		}
		id, err := s.replaceKitItem(ctx, picture.String(), item.Hash, old.Sticker, wanted)
		if errors.Is(err, errSkip) || errors.Is(err, ErrInvalid) {
			slog.Warn("跳过套组中的一张表情", "id", item.ID, "error", err)
			continue
		}
		if err != nil {
			return err
		}
		state.Items[item.ID] = kitItem{Hash: item.Hash, Sticker: id}
		if err := s.db.SetSetting(ctx, kitKey, state); err != nil {
			return err
		}
		s.report(func(v *KitStatus) { v.Done++ })
	}
	for id, item := range state.Items {
		if listed[id] {
			continue
		}
		if _, err := s.db.Write.ExecContext(ctx, `DELETE FROM stickers WHERE id = ? AND source = ?`, item.Sticker, SourceKit); err != nil {
			return err
		}
		delete(state.Items, id)
	}
	return s.db.SetSetting(ctx, kitKey, state)
}

// replaceKitItem 下载一张图片并返回表情编号。old 是同一张图的旧版本，更新时沿用它的审核结果。
func (s *Service) replaceKitItem(ctx context.Context, address, hash, old string, wanted Sticker) (string, error) {
	if old != "" {
		previous, err := s.get(ctx, old)
		if errors.Is(err, store.ErrNotFound) {
			return old, nil // 管理员已经删除
		}
		if err != nil {
			return "", err
		}
		wanted.Status, wanted.Note = previous.Status, previous.Note
	}
	data, err := s.download(ctx, address, maxKitImage)
	if err != nil {
		return "", err
	}
	sum := sha1.Sum(data) // #nosec G401 -- 同上
	if hash == "" || !strings.HasPrefix(hex.EncodeToString(sum[:]), hash) {
		return "", fmt.Errorf("%w: 内容与清单不符", errSkip)
	}
	v, err := s.install(ctx, data, SourceKit, wanted)
	if err != nil {
		return "", err
	}
	if old != "" && old != v.ID {
		if _, err := s.db.Write.ExecContext(ctx, `DELETE FROM stickers WHERE id = ? AND source = ?`, old, SourceKit); err != nil {
			return "", err
		}
	}
	return v.ID, nil
}

func (s *Service) kitJSON(ctx context.Context, address string, out any) error {
	raw, err := s.download(ctx, address, maxKitFile)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return fmt.Errorf("读取 %s: %w", address, err)
	}
	return nil
}

func (s *Service) download(ctx context.Context, address string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "MofuBot")
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if slices.Contains([]int{http.StatusNotFound, http.StatusGone, http.StatusForbidden}, resp.StatusCode) {
		return nil, fmt.Errorf("%w: %s 返回 %s", errSkip, address, resp.Status)
	}
	// 其余错误多半是限流或故障，停下来稍后重试。
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s 返回 %s", address, resp.Status)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err == nil && int64(len(data)) > limit {
		err = fmt.Errorf("%w: %s 超过 %d MB", errSkip, address, limit>>20)
	}
	return data, err
}

// credit 返回套组表情的署名，其余来源没有署名。
func (s *Service) credit(ctx context.Context, v *Sticker) (*assistant.Source, error) {
	if v.Source != SourceKit {
		return nil, nil
	}
	state := kitState{}
	err := s.db.Setting(ctx, kitKey, &state)
	return state.Credit, err
}

package sticker

import (
	"cmp"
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
	kitSchema = "sticker-kit/1"
	kitsKey   = "sticker_kits"
	// oldKitKey 是只支持一个套组时的安装记录。
	oldKitKey  = "sticker_kit"
	maxKits    = 20
	maxKitFile = 8 << 20
	// maxKitImage 比上传的上限宽，动图套组里有不少超过 2 MB 的。
	maxKitImage = 6 << 20
)

var kitName = regexp.MustCompile(`^[\w-]+$`)

// errSkip 表示单张图片不可用，不影响其余图片。
var errSkip = errors.New("图片不可用")

// kitState 是一个套组的安装记录。
type kitState struct {
	URL    string             `json:"url"`
	Credit *assistant.Source  `json:"credit,omitempty"`
	Packs  []Pack             `json:"packs,omitempty"`
	Items  map[string]kitItem `json:"items"`
}

type kitItem struct {
	Hash    string `json:"hash"`
	Sticker string `json:"sticker"`
	Pack    string `json:"pack,omitempty"`
}

// Pack 是套组里的一组表情，由作者划分。
type Pack struct {
	// ID 是分组编号，见 Settings.Off。
	ID    string `json:"id"`
	Title string `json:"title"`
}

// Kit 是一个在线套组和它的同步情况。
type Kit struct {
	URL    string            `json:"url"`
	Credit *assistant.Source `json:"credit,omitempty"`
	Packs  []Pack            `json:"packs"`
	progress
}

// progress 是同步进度，Total 与 Done 只算启用的分组。
type progress struct {
	Total   int    `json:"total"`
	Done    int    `json:"done"`
	Syncing bool   `json:"syncing"`
	Error   string `json:"error,omitempty"`
}

func packID(address, pack string) string { return address + "#" + pack }

type kitMeta struct {
	Schema      string `json:"schema"`
	Kit         string `json:"kit"`
	Attribution struct {
		Author string `json:"author"`
		Links  []struct {
			URL string `json:"url"`
		} `json:"links"`
	} `json:"attribution"`
	Packs []struct {
		Key   string `json:"key"`
		Title string `json:"title"`
	} `json:"packs"`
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
		sync, stop := context.WithCancel(ctx)
		s.mu.Lock()
		s.stop = stop
		s.mu.Unlock()
		err := s.SyncKits(sync)
		interrupted := sync.Err() != nil
		stop()
		if err != nil && !interrupted {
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

// kitStates 读取全部套组的安装记录。
func (s *Service) kitStates(ctx context.Context) ([]*kitState, error) {
	var list []*kitState
	if err := s.db.Setting(ctx, kitsKey, &list); err != nil || list != nil {
		return list, err
	}
	old := &kitState{}
	if err := s.db.Setting(ctx, oldKitKey, old); err != nil || old.URL == "" {
		return nil, err
	}
	return []*kitState{old}, nil
}

// Kits 按设置的顺序列出在线套组。
func (s *Service) Kits(ctx context.Context) ([]Kit, error) {
	config, err := s.Settings(ctx)
	if err != nil {
		return nil, err
	}
	states, err := s.kitStates(ctx)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Kit, 0, len(config.Kits))
	for _, address := range config.Kits {
		v := Kit{URL: address, Packs: []Pack{}, progress: s.syncs[address]}
		for _, state := range states {
			if state.URL == address {
				v.Credit, v.Packs = state.Credit, append(v.Packs, state.Packs...)
			}
		}
		out = append(out, v)
	}
	return out, nil
}

func (s *Service) report(address string, update func(*progress)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v := s.syncs[address]
	update(&v)
	s.syncs[address] = v
}

func validKit(raw string) error {
	if u, err := url.Parse(raw); err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil || strings.Contains(raw, "#") {
		return fmt.Errorf("%w: 套组地址必须以 https:// 开头，不能带 #", ErrInvalid)
	}
	return nil
}

// SyncKits 让表情库与设置里的在线套组一致：下载新增和更新的图片，移除作者撤下的图片。
// 管理员删除或拒绝过的表情保持原样。去掉的套组移除它的表情，停用的分组保留已有的、不再更新。
// 一个套组失败不影响其余的。
func (s *Service) SyncKits(ctx context.Context) error {
	config, err := s.Settings(ctx)
	if err != nil {
		return err
	}
	all, err := s.kitStates(ctx)
	if err != nil {
		return err
	}
	states := make([]*kitState, 0, len(config.Kits))
	for _, address := range config.Kits {
		i := slices.IndexFunc(all, func(v *kitState) bool { return v.URL == address })
		if i < 0 {
			states = append(states, &kitState{URL: address})
		} else {
			states = append(states, all[i])
		}
	}
	if err := s.saveKits(ctx, states); err != nil {
		return err
	}
	var errs []error
	for _, state := range states {
		err := s.syncKit(ctx, config, state, states)
		if ctx.Err() != nil {
			return ctx.Err() // 进度留给下一次同步更新
		}
		if err != nil {
			errs = append(errs, fmt.Errorf("%s: %w", state.URL, err))
		}
		s.report(state.URL, func(v *progress) {
			v.Syncing = false
			if err != nil {
				v.Error = err.Error()
			}
		})
	}
	return errors.Join(errs...)
}

// saveKits 保存留下的套组，并删除不属于它们的套组表情，包括上次存到一半的。
func (s *Service) saveKits(ctx context.Context, keep []*kitState) error {
	used := []string{}
	for _, state := range keep {
		for _, item := range state.Items {
			used = append(used, item.Sticker)
		}
	}
	raw, _ := json.Marshal(used)
	if _, err := s.db.Write.ExecContext(ctx, `DELETE FROM stickers WHERE source = ? AND id NOT IN (SELECT value FROM json_each(?))`, SourceKit, string(raw)); err != nil {
		return err
	}
	return s.db.SetSetting(ctx, kitsKey, keep)
}

// dropItem 删除套组里的一张表情。几个套组里有同一张图时只存一份，还有别的套组用着就留下。
func (s *Service) dropItem(ctx context.Context, id string, keep []*kitState) error {
	for _, state := range keep {
		for _, item := range state.Items {
			if item.Sticker == id {
				return nil
			}
		}
	}
	_, err := s.db.Write.ExecContext(ctx, `DELETE FROM stickers WHERE id = ? AND source = ?`, id, SourceKit)
	return err
}

func (s *Service) syncKit(ctx context.Context, config Settings, state *kitState, states []*kitState) error {
	address := state.URL
	off := func(pack string) bool { return slices.Contains(config.Off, packID(address, pack)) }
	if len(state.Packs) > 0 && !slices.ContainsFunc(state.Packs, func(v Pack) bool { return !slices.Contains(config.Off, v.ID) }) {
		return nil // 全部停用，不用去作者的网站查
	}
	s.report(address, func(v *progress) { *v = progress{Syncing: true} })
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
	titles := map[string]string{}
	for _, v := range meta.Packs {
		titles[v.Key] = strings.TrimSpace(v.Title)
	}
	state.Packs = nil
	total := 0
	for _, item := range manifest.Items {
		if id := packID(address, item.Pack); !slices.ContainsFunc(state.Packs, func(v Pack) bool { return v.ID == id }) {
			state.Packs = append(state.Packs, Pack{ID: id, Title: clip(cmp.Or(titles[item.Pack], item.Pack), 60)})
		}
		if old, ok := state.Items[item.ID]; ok {
			old.Pack = item.Pack
			state.Items[item.ID] = old
		}
		if !off(item.Pack) {
			total++
		}
	}
	slices.SortFunc(state.Packs, func(a, b Pack) int { return cmp.Compare(a.ID, b.ID) })
	save := func() error { return s.db.SetSetting(ctx, kitsKey, states) }
	if err := save(); err != nil {
		return err
	}
	done := func(v *progress) { v.Done++ }
	s.report(address, func(v *progress) { v.Total = total })

	known := map[string]int{}
	for i, v := range meta.Stickers {
		known[v.ID] = i
	}
	listed := map[string]bool{}
	for _, item := range manifest.Items {
		listed[item.ID] = true
		if off(item.Pack) {
			continue
		}
		i, ok := known[item.ID]
		old, installed := state.Items[item.ID]
		if !ok || installed && old.Hash == item.Hash {
			s.report(address, done)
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
		state.Items[item.ID] = kitItem{Hash: item.Hash, Sticker: id, Pack: item.Pack}
		if old.Sticker != "" && old.Sticker != id {
			if err := s.dropItem(ctx, old.Sticker, states); err != nil {
				return err
			}
		}
		if err := save(); err != nil {
			return err
		}
		s.report(address, done)
	}
	for id, item := range state.Items {
		if listed[id] {
			continue
		}
		delete(state.Items, id)
		if err := s.dropItem(ctx, item.Sticker, states); err != nil {
			return err
		}
	}
	return save()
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
	states, err := s.kitStates(ctx)
	for _, state := range states {
		for _, item := range state.Items {
			if item.Sticker == v.ID {
				return state.Credit, err
			}
		}
	}
	return nil, err
}

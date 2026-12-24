package sticker

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"path"
	"slices"
	"strings"

	"github.com/VOD-Studio/mofubot/internal/store"
)

// SourcePack 表示由管理员上传的压缩包分组。
const SourcePack = "pack"

const (
	localPacksKey   = "sticker_local_packs"
	localPackPrefix = "pack:"
)

// LocalPack 是管理员上传的压缩包分组。
type LocalPack struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Count int    `json:"count"`
}

type localPackState struct {
	ID    string   `json:"id"`
	Title string   `json:"title"`
	Items []string `json:"items"`
}

func (s *Service) localPackStates(ctx context.Context) ([]*localPackState, error) {
	var list []*localPackState
	err := s.db.Setting(ctx, localPacksKey, &list)
	return list, err
}

// LocalPacks 列出所有本地导入的压缩包分组。
func (s *Service) LocalPacks(ctx context.Context) ([]LocalPack, error) {
	states, err := s.localPackStates(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]LocalPack, 0, len(states))
	for _, st := range states {
		out = append(out, LocalPack{ID: st.ID, Title: st.Title, Count: len(st.Items)})
	}
	return out, nil
}

// ImportZip 读取本地上传的 .zip 压缩包，解压其中的图片并创建为一个独立的表情包组。
func (s *Service) ImportZip(ctx context.Context, filename string, r io.Reader) (pack LocalPack, added, skipped int, err error) {
	tmp, err := os.CreateTemp("", "mofubot-pack-*.zip")
	if err != nil {
		return LocalPack{}, 0, 0, err
	}
	tmpPath := tmp.Name()
	defer func() {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
	}()

	written, err := io.Copy(tmp, io.LimitReader(r, maxZipSize+1))
	if err != nil {
		return LocalPack{}, 0, 0, err
	}
	if written > maxZipSize {
		return LocalPack{}, 0, 0, fmt.Errorf("%w: 压缩包超过 %d MB", ErrInvalid, maxZipSize>>20)
	}
	if err := tmp.Close(); err != nil {
		return LocalPack{}, 0, 0, err
	}

	cleanName := strings.TrimSpace(path.Base(strings.ReplaceAll(filename, "\\", "/")))
	fallback := strings.TrimSuffix(cleanName, path.Ext(cleanName))
	if fallback == "" || fallback == "." {
		fallback = "导入的表情包"
	}

	b := make([]byte, 8)
	_, _ = rand.Read(b)
	id := localPackPrefix + hex.EncodeToString(b)

	src, err := parseZipArchive(tmpPath, id, fallback, "")
	if err != nil {
		return LocalPack{}, 0, 0, err
	}

	title := fallback
	if len(src.packs) > 0 && src.packs[0].Title != "" {
		title = src.packs[0].Title
	}
	state := &localPackState{ID: id, Title: clip(title, 60)}
	seen := map[string]bool{}
	for _, item := range src.items {
		wanted := Sticker{
			Description: item.description,
			Emotions:    item.emotions,
			Status:      item.status,
			Note:        item.note,
		}
		v, installErr := s.install(ctx, item.data, SourcePack, wanted)
		if installErr != nil {
			skipped++
			continue
		}
		if !seen[v.ID] {
			seen[v.ID] = true
			state.Items = append(state.Items, v.ID)
			added++
		}
	}
	if len(state.Items) == 0 {
		return LocalPack{}, 0, skipped, fmt.Errorf("%w: 压缩包里没有可用的表情图片", ErrInvalid)
	}

	states, err := s.localPackStates(ctx)
	if err != nil {
		return LocalPack{}, 0, skipped, err
	}
	states = append(states, state)
	if err := s.db.SetSetting(ctx, localPacksKey, states); err != nil {
		return LocalPack{}, 0, skipped, err
	}
	return LocalPack{ID: state.ID, Title: cmp.Or(state.Title, fallback), Count: len(state.Items)}, added, skipped, nil
}

// DeleteLocalPack 移除一个本地压缩包分组，并删除只属于该分组的表情。
func (s *Service) DeleteLocalPack(ctx context.Context, id string) error {
	states, err := s.localPackStates(ctx)
	if err != nil {
		return err
	}
	idx := slices.IndexFunc(states, func(st *localPackState) bool { return st.ID == id })
	if idx < 0 {
		return store.ErrNotFound
	}
	removed := states[idx]
	remaining := append(states[:idx], states[idx+1:]...)
	if err := s.db.SetSetting(ctx, localPacksKey, remaining); err != nil {
		return err
	}
	// 同步清理停用列表里的分组记录。
	if cfg, err := s.Settings(ctx); err == nil && slices.Contains(cfg.Off, id) {
		cfg.Off = slices.DeleteFunc(cfg.Off, func(v string) bool { return v == id })
		_ = s.db.SetSetting(ctx, settingsKey, cfg)
	}
	kits, err := s.kitStates(ctx)
	if err != nil {
		return err
	}
	for _, stickerID := range removed.Items {
		if s.stickerInUse(stickerID, kits, remaining) {
			continue
		}
		if _, err := s.db.Write.ExecContext(ctx, `DELETE FROM stickers WHERE id = ? AND source = ?`, stickerID, SourcePack); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) stickerInUse(id string, kits []*kitState, packs []*localPackState) bool {
	for _, k := range kits {
		for _, item := range k.Items {
			if item.Sticker == id {
				return true
			}
		}
	}
	for _, p := range packs {
		if slices.Contains(p.Items, id) {
			return true
		}
	}
	return false
}

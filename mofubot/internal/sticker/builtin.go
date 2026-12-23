package sticker

import (
	"context"
	"embed"
	"encoding/json"
	"fmt"
	"slices"
)

// SourceBuiltin 表示随程序附带的表情。
const SourceBuiltin = "builtin"

const builtinKey = "sticker_builtin"

//go:embed builtin
var builtin embed.FS

// InstallBuiltin 把还没有装过的内置表情加入表情库，直接可用。
// 装过的文件名会记下来，管理员删除或修改后重启不会恢复。
func (s *Service) InstallBuiltin(ctx context.Context) error {
	raw, err := builtin.ReadFile("builtin/index.json")
	if err != nil {
		return err
	}
	var list []struct {
		File        string   `json:"file"`
		Description string   `json:"description"`
		Emotions    []string `json:"emotions"`
	}
	if err := json.Unmarshal(raw, &list); err != nil {
		return err
	}
	var installed []string
	if err := s.db.Setting(ctx, builtinKey, &installed); err != nil {
		return err
	}
	for _, item := range list {
		if slices.Contains(installed, item.File) {
			continue
		}
		data, err := builtin.ReadFile("builtin/" + item.File)
		if err != nil {
			return err
		}
		v, created, err := s.Add(ctx, data, SourceBuiltin, StatusPending)
		if err != nil {
			return fmt.Errorf("%s: %w", item.File, err)
		}
		// 上次写入说明前中断时，表情已经存在但仍待审核。
		if created || v.Source == SourceBuiltin && v.Status == StatusPending {
			v.Description, v.Emotions, v.Status = item.Description, item.Emotions, StatusApproved
			if _, err := s.Save(ctx, v.ID, *v); err != nil {
				return fmt.Errorf("%s: %w", item.File, err)
			}
		}
		installed = append(installed, item.File)
		if err := s.db.SetSetting(ctx, builtinKey, installed); err != nil {
			return err
		}
	}
	return nil
}

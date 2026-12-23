package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

// Setting 读取一项全局设置到 out。没有保存过时保持 out 原有的默认值。
func (d *DB) Setting(ctx context.Context, key string, out any) error {
	var data string
	err := d.Read.QueryRowContext(ctx, `SELECT data FROM app_settings WHERE key = ?`, key).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return json.Unmarshal([]byte(data), out)
}

// SetSetting 保存一项全局设置。
func (d *DB) SetSetting(ctx context.Context, key string, v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	_, err = d.Write.ExecContext(ctx, `INSERT INTO app_settings (key, data) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET data = excluded.data`, key, string(raw))
	return err
}

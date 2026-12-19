// Package drawpreset 定义抽签短链预设的领域实体、校验规则与仓储契约。
package drawpreset

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"math/big"
	"regexp"
	"strings"
	"time"

	"violet-api/internal/domain/shared"
)

const (
	// DefaultCodeLength 生成短链码的默认长度（30^6 ≈ 7.29 亿种组合）。
	DefaultCodeLength = 6
	// DefaultTTL 预设短链默认有效期。
	DefaultTTL = 30 * 24 * time.Hour
	// MaxPayloadBytes 单条抽签预设 JSON 最大体积（64 KiB）。
	MaxPayloadBytes = 64 << 10
)

// ErrCodeConflict 短链码主键冲突，由应用层捕获并重试生成。
var ErrCodeConflict = errors.New("draw preset code conflict")

// codeAlphabet 去除易混淆字符（0/o/1/l/i）的 URL 安全短码字母表。
const codeAlphabet = "abcdefghjkmnpqrstuvwxyz23456789"

var validCodePattern = regexp.MustCompile(`^[a-zA-Z0-9]{4,16}$`)

// Preset 抽签短链预设聚合，按随机短码索引完整的前端抽签配置快照。
type Preset struct {
	// Code 全局唯一的 URL 短码（4-16 位字母数字，默认 6 位无歧义小写字母与数字）
	Code string
	// Payload 经合法性校验的抽签配置 JSON 对象字节快照（最大 64 KiB）
	Payload []byte
	// CreatedAt 预设创建时间（UTC）
	CreatedAt time.Time
	// ExpiresAt 预设过期时间（UTC），过期后对外视同不存在
	ExpiresAt time.Time
}

// NewPreset 校验短码与 JSON 配置对象后构造抽签预设实体。
func NewPreset(code string, payload []byte, now time.Time, ttl time.Duration) (*Preset, error) {
	normalizedCode, err := ParseCode(code)
	if err != nil {
		return nil, err
	}
	normalizedPayload, err := NormalizePayload(payload)
	if err != nil {
		return nil, err
	}
	if ttl <= 0 {
		ttl = DefaultTTL
	}
	created := now.UTC()
	return &Preset{
		Code:      normalizedCode,
		Payload:   normalizedPayload,
		CreatedAt: created,
		ExpiresAt: created.Add(ttl),
	}, nil
}

// IsExpired 判断预设在给定时刻是否已超过有效期（含边界）。
func (p *Preset) IsExpired(now time.Time) bool {
	return !now.Before(p.ExpiresAt)
}

// ParseCode 校验并规整短链码（去除首尾空白并转小写）。
func ParseCode(raw string) (string, error) {
	code := strings.ToLower(strings.TrimSpace(raw))
	if !validCodePattern.MatchString(code) {
		return "", shared.BadRequest("无效的抽签短链码")
	}
	return code, nil
}

// NormalizePayload 校验抽签预设为非空合法 JSON 对象并压缩多余空白。
func NormalizePayload(raw []byte) ([]byte, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return nil, shared.BadRequest("抽签配置不能为空")
	}
	if len(trimmed) > MaxPayloadBytes {
		return nil, shared.BadRequest("抽签配置体积超过限制")
	}
	if trimmed[0] != '{' || !json.Valid(trimmed) {
		return nil, shared.BadRequest("抽签配置必须是有效的 JSON 对象")
	}
	var compacted bytes.Buffer
	if err := json.Compact(&compacted, trimmed); err != nil {
		return nil, shared.BadRequest("抽签配置 JSON 格式错误")
	}
	if compacted.Len() > MaxPayloadBytes {
		return nil, shared.BadRequest("抽签配置体积超过限制")
	}
	return compacted.Bytes(), nil
}

// GenerateCode 使用加密安全随机源生成指定长度的无歧义短码。
func GenerateCode(length int) (string, error) {
	if length < 4 || length > 16 {
		length = DefaultCodeLength
	}
	maxIdx := big.NewInt(int64(len(codeAlphabet)))
	out := make([]byte, length)
	for i := range out {
		n, err := rand.Int(rand.Reader, maxIdx)
		if err != nil {
			return "", shared.Internal("生成抽签短链码失败", err)
		}
		out[i] = codeAlphabet[n.Int64()]
	}
	return string(out), nil
}

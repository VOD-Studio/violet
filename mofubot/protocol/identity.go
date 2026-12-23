package protocol

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

// IdentityKey 是网站签发用户身份所用密钥的公开部分。
type IdentityKey struct {
	ID string `json:"id"`
	// PublicKey 是 32 字节 Ed25519 公钥的标准 base64 编码。
	PublicKey string `json:"public_key"`
}

// Decode 返回可用于校验的公钥。
func (k IdentityKey) Decode() (ed25519.PublicKey, error) {
	raw, err := base64.StdEncoding.DecodeString(k.PublicKey)
	if err != nil || len(raw) != ed25519.PublicKeySize || k.ID == "" {
		return nil, fmt.Errorf("identity key %q 无效，需要 id 与 32 字节 Ed25519 公钥", k.ID)
	}
	return raw, nil
}

// Identity 是网站为当前登录用户签发的短期身份。
//
// 令牌为 EdDSA 签名的 JWT。MofuBot 只持有公钥，因此能校验但不能伪造用户。
type Identity struct {
	Audience  string `json:"aud"`
	Subject   string `json:"sub"`
	Name      string `json:"name"`
	Avatar    string `json:"avatar,omitempty"`
	Admin     bool   `json:"admin,omitempty"`
	TokenID   string `json:"jti"`
	IssuedAt  int64  `json:"iat"`
	ExpiresAt int64  `json:"exp"`
}

// Audience 是身份令牌固定的受众，防止网站的其他令牌被误用。
const Audience = "mofubot"

// ErrInvalidIdentity 表示身份令牌无法通过校验。
var ErrInvalidIdentity = errors.New("用户身份无效或已过期")

type identityHeader struct {
	Algorithm string `json:"alg"`
	Type      string `json:"typ"`
	KeyID     string `json:"kid"`
}

// SignIdentity 用网站私钥签发身份令牌。aud 与 iat 由本函数填写。
func SignIdentity(keyID string, key ed25519.PrivateKey, id Identity, now time.Time, ttl time.Duration) (string, error) {
	if id.Subject == "" || id.TokenID == "" {
		return "", errors.New("身份缺少 sub 或 jti")
	}
	if ttl <= 0 || ttl > MaxIdentityTTL {
		return "", fmt.Errorf("身份有效期必须在 0 到 %s 之间", MaxIdentityTTL)
	}
	id.Audience, id.IssuedAt, id.ExpiresAt = Audience, now.Unix(), now.Add(ttl).Unix()
	header, err := json.Marshal(identityHeader{Algorithm: "EdDSA", Type: "JWT", KeyID: keyID})
	if err != nil {
		return "", err
	}
	claims, err := json.Marshal(id)
	if err != nil {
		return "", err
	}
	enc := base64.RawURLEncoding
	signing := enc.EncodeToString(header) + "." + enc.EncodeToString(claims)
	return signing + "." + enc.EncodeToString(ed25519.Sign(key, []byte(signing))), nil
}

// VerifyIdentity 校验令牌的签名、受众与有效期。
func VerifyIdentity(token string, keys map[string]ed25519.PublicKey, now time.Time) (*Identity, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 || len(token) > 4096 {
		return nil, ErrInvalidIdentity
	}
	enc := base64.RawURLEncoding
	var header identityHeader
	if raw, err := enc.DecodeString(parts[0]); err != nil || json.Unmarshal(raw, &header) != nil {
		return nil, ErrInvalidIdentity
	}
	key, ok := keys[header.KeyID]
	if !ok || header.Algorithm != "EdDSA" {
		return nil, ErrInvalidIdentity
	}
	signature, err := enc.DecodeString(parts[2])
	if err != nil || !ed25519.Verify(key, []byte(parts[0]+"."+parts[1]), signature) {
		return nil, ErrInvalidIdentity
	}
	raw, err := enc.DecodeString(parts[1])
	if err != nil {
		return nil, ErrInvalidIdentity
	}
	var id Identity
	if err := json.NewDecoder(bytes.NewReader(raw)).Decode(&id); err != nil {
		return nil, ErrInvalidIdentity
	}
	const skew = 60
	switch t := now.Unix(); {
	case id.Audience != Audience, id.Subject == "", id.TokenID == "":
		return nil, ErrInvalidIdentity
	case id.IssuedAt > t+skew, id.ExpiresAt <= t:
		return nil, ErrInvalidIdentity
	case id.ExpiresAt-id.IssuedAt > int64(MaxIdentityTTL/time.Second):
		return nil, ErrInvalidIdentity
	}
	return &id, nil
}

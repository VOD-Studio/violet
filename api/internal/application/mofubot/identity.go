package mofubot

import (
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

const identityTTL = 10 * time.Minute

var errInvalidIdentity = errors.New("身份令牌无效")

// User 签发身份所需的用户资料。
type User struct {
	ID   string
	Name string
	// DisplayName 显示名，可以和别人重复，没有设置时为空。
	DisplayName string
	Avatar      string
	Admin       bool
}

type identityClaims struct {
	Audience  string `json:"aud"`
	Subject   string `json:"sub"`
	Name      string `json:"name"`
	Avatar    string `json:"avatar,omitempty"`
	Admin     bool   `json:"admin,omitempty"`
	ID        string `json:"jti"`
	IssuedAt  int64  `json:"iat"`
	ExpiresAt int64  `json:"exp"`
}

// signer 签发与校验用户身份。私钥由本站密钥派生，重启后保持不变；
// 不能由站点密钥派生，否则 MofuBot 也能算出私钥。
type signer struct {
	key ed25519.PrivateKey
	id  string
}

func newSigner(secret []byte) signer {
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte("mofubot-identity-v1"))
	key := ed25519.NewKeyFromSeed(mac.Sum(nil))
	sum := sha256.Sum256(key.Public().(ed25519.PublicKey))
	return signer{key: key, id: hex.EncodeToString(sum[:4])}
}

func (s signer) public() []byte { return s.key.Public().(ed25519.PublicKey) }

func (s signer) sign(user User, grantID string, now time.Time) string {
	encode := func(v any) string {
		raw, _ := json.Marshal(v) // 只含字符串与数字，不会失败
		return base64.RawURLEncoding.EncodeToString(raw)
	}
	signed := encode(map[string]string{"alg": "EdDSA", "typ": "JWT", "kid": s.id}) + "." + encode(identityClaims{
		Audience: "mofubot", Subject: user.ID, Name: user.Name, Avatar: user.Avatar, Admin: user.Admin,
		ID: grantID, IssuedAt: now.Unix(), ExpiresAt: now.Add(identityTTL).Unix(),
	})
	return signed + "." + base64.RawURLEncoding.EncodeToString(ed25519.Sign(s.key, []byte(signed)))
}

// verify 只接受本站签发且未过期的令牌。算法固定，不读取头部声明。
func (s signer) verify(token string, now time.Time) (*identityClaims, error) {
	signed, signature, ok := cutLast(token, ".")
	if !ok {
		return nil, errInvalidIdentity
	}
	raw, err := base64.RawURLEncoding.DecodeString(signature)
	if err != nil || !ed25519.Verify(s.public(), []byte(signed), raw) {
		return nil, errInvalidIdentity
	}
	_, payload, _ := strings.Cut(signed, ".")
	body, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil {
		return nil, errInvalidIdentity
	}
	var claims identityClaims
	if json.Unmarshal(body, &claims) != nil || claims.Audience != "mofubot" || claims.Subject == "" || now.Unix() >= claims.ExpiresAt {
		return nil, errInvalidIdentity
	}
	return &claims, nil
}

func cutLast(s, sep string) (before, after string, ok bool) {
	i := strings.LastIndex(s, sep)
	if i < 0 {
		return s, "", false
	}
	return s[:i], s[i+len(sep):], true
}

func randomID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

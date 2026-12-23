package mofubot

import (
	"context"
	"encoding/base64"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	appchat "violet-api/internal/application/chat"
	app "violet-api/internal/application/mofubot"
)

const (
	// maxImage 转交图片的大小上限，过大时只会以“发了图片”之类的文字出现。
	maxImage = 4 << 20
	// maxVoice 与站内语音消息的上限相同，MofuBot 也按这个大小接收。
	maxVoice         = appchat.MaxFederationAudioSize
	federatedTimeout = 15 * time.Second
	federatedMedia   = "/federated-media/"
)

// Images 读取本站上传目录中的图片，以及其他站点成员在跨站群聊里发的图片。
type Images struct {
	dir, prefix     string
	sidecar, secret string
}

// NewImages 的 sidecar 是 Kizuna 边车的内网地址，没有启用跨站群聊时为空。
func NewImages(dir, prefix, sidecar, secret string) *Images {
	return &Images{dir: dir, prefix: prefix, sidecar: strings.TrimRight(sidecar, "/"), secret: secret}
}

var _ app.ImageReader = (*Images)(nil)

// DataURL 见 app.ImageReader。调用方须已确认消息所在的会话允许 MofuBot 阅读。
func (i *Images) DataURL(ctx context.Context, address string) string {
	address, _, _ = strings.Cut(address, "?")
	data := i.read(ctx, address, maxImage)
	mime := http.DetectContentType(data)
	if !strings.HasPrefix(mime, "image/") {
		return ""
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
}

// VoiceURL 见 app.ImageReader。调用方须已确认消息所在的会话允许 MofuBot 阅读。
func (i *Images) VoiceURL(ctx context.Context, address, mime string) string {
	address, _, _ = strings.Cut(address, "?")
	data := i.read(ctx, address, maxVoice)
	if len(data) == 0 {
		return ""
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
}

func (i *Images) read(ctx context.Context, address string, limit int64) []byte {
	if strings.HasPrefix(address, "/api/v1/chat/") {
		if _, id, ok := strings.Cut(address, federatedMedia); ok && i.sidecar != "" {
			return i.federated(ctx, id, limit)
		}
		return nil
	}
	name, ok := strings.CutPrefix(address, strings.TrimSuffix(i.prefix, "/")+"/")
	if !ok {
		return nil
	}
	root, err := os.OpenRoot(i.dir)
	if err != nil {
		return nil
	}
	defer func() { _ = root.Close() }()
	info, err := root.Stat(name)
	if err != nil || info.Size() > limit {
		return nil
	}
	data, err := root.ReadFile(name)
	if err != nil {
		return nil
	}
	return data
}

func (i *Images) federated(ctx context.Context, id string, limit int64) []byte {
	id, err := url.PathUnescape(id)
	if err != nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, federatedTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, i.sidecar+"/local/v1/media/"+url.PathEscape(id), nil)
	if err != nil {
		return nil
	}
	req.Header.Set("Authorization", "Bearer "+i.secret)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil || resp.StatusCode != http.StatusOK || int64(len(data)) > limit {
		return nil
	}
	return data
}

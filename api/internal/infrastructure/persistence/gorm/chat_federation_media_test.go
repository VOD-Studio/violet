package gorm

import (
	"encoding/json"
	"testing"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/stretchr/testify/require"
)

func TestFederationBody_MultiImageAndVideoMedia(t *testing.T) {
	t.Run("多图携带占位 caption 时剥离为空正文以保留画廊布局", func(t *testing.T) {
		payload, err := json.Marshal(v1.MediaMessageContent{
			Items: []v1.MediaItem{
				{MediaID: "img1@lxq.info", MimeType: "image/png", Size: 1024},
				{MediaID: "img2@lxq.info", MimeType: "IMAGE/JPEG; charset=binary", Size: 0},
			},
			Caption: "[图片]",
		})
		require.NoError(t, err)

		body, msgType, err := federationBody(v1.EventMessageMedia, payload, "[图片]")
		require.NoError(t, err)
		require.Equal(t, "image", msgType)
		require.Empty(t, body)
	})

	t.Run("多图携带真实配文时保留配文", func(t *testing.T) {
		payload, err := json.Marshal(v1.MediaMessageContent{
			Items: []v1.MediaItem{
				{MediaID: "img1@lxq.info", MimeType: "image/png", Size: 1024},
				{MediaID: "img2@lxq.info", MimeType: "image/webp", Size: 2048},
			},
			Caption: "今日份合集",
		})
		require.NoError(t, err)

		body, msgType, err := federationBody(v1.EventMessageMedia, payload, "[图片]")
		require.NoError(t, err)
		require.Equal(t, "image", msgType)
		require.Equal(t, "今日份合集", body)
	})

	t.Run("视频媒体识别为 video 类型并剥离视频占位 caption", func(t *testing.T) {
		payload, err := json.Marshal(v1.MediaMessageContent{
			Items: []v1.MediaItem{
				{MediaID: "vid1@lxq.info", MimeType: "video/mp4", Size: 20 << 20},
			},
			Caption: "[视频]",
		})
		require.NoError(t, err)

		body, msgType, err := federationBody(v1.EventMessageMedia, payload, "[视频]")
		require.NoError(t, err)
		require.Equal(t, "video", msgType)
		require.Empty(t, body)
	})
}

func TestFederatedQuickTimeVideo(t *testing.T) {
	payload, err := json.Marshal(v1.MediaMessageContent{
		Items: []v1.MediaItem{{MediaID: "clip1@site-b.example", MimeType: "video/quicktime", Size: 20 << 20}},
	})
	require.NoError(t, err)
	body, msgType, err := federationBody(v1.EventMessageMedia, payload, "[视频]")
	require.NoError(t, err)
	require.Equal(t, "video", msgType)
	require.Empty(t, body)
}

func TestFederatedVoiceMessage(t *testing.T) {
	payload, err := json.Marshal(v1.MediaMessageContent{
		Items:   []v1.MediaItem{{MediaID: "voice1@lxq.info", MimeType: "audio/mpeg", Size: 2 << 20}},
		Caption: "晚安",
	})
	require.NoError(t, err)
	body, msgType, err := federationBody(v1.EventMessageMedia, payload, "[语音] 晚安")
	require.NoError(t, err)
	require.Equal(t, "voice", msgType)
	require.Equal(t, "晚安", body)
	require.False(t, validFederatedAttachment(v1.MediaItem{MediaID: "voice1@lxq.info", MimeType: "audio/mpeg", Size: (10 << 20) + 1}))
}

func TestFederatedFileMessage(t *testing.T) {
	file := v1.MediaItem{MediaID: "file1@lxq.info", MimeType: "application/octet-stream", Size: 2048, Alt: "原图.png"}
	parse := func(item v1.MediaItem, caption string) (string, string) {
		payload, err := json.Marshal(v1.MediaMessageContent{Items: []v1.MediaItem{item}, Caption: caption})
		require.NoError(t, err)
		body, msgType, err := federationBody(v1.EventMessageMedia, payload, "文件：原图.png（2048 bytes）\nhttps://lxq.info/f")
		require.NoError(t, err)
		return body, msgType
	}
	body, msgType := parse(file, "请查收")
	require.Equal(t, "file", msgType)
	require.Equal(t, "请查收", body)
	body, _ = parse(file, "")
	require.Empty(t, body)

	// 对端按 Kizuna 新格式显式标明 kind="file" 并带原生 MIME 时，白名单扩展名同样识别为文件。
	typedFile := v1.MediaItem{MediaID: "file2@lxq.info", Kind: v1.MediaKindFile, MimeType: "application/pdf", Name: "report.pdf", Size: 4096}
	body, msgType = parse(typedFile, "请看文档")
	require.Equal(t, "file", msgType)
	require.Equal(t, "请看文档", body)

	// 类型不在白名单内、过大、没有文件名，以及不认识的 MIME 都显示说明文字和链接。
	big, unnamed, script, unknown := file, file, file, file
	big.Size, unnamed.Alt, script.Alt, unknown.MimeType = (50<<20)+1, "", "run.exe", "application/x-future"
	badTyped := v1.MediaItem{MediaID: "file3@lxq.info", Kind: v1.MediaKindFile, MimeType: "application/x-msdownload", Name: "run.exe", Size: 100}
	for _, item := range []v1.MediaItem{big, unnamed, script, unknown, badTyped} {
		body, msgType = parse(item, "")
		require.Equal(t, "text", msgType)
		require.Equal(t, "文件：原图.png（2048 bytes）\nhttps://lxq.info/f", body)
	}
}

func TestValidFederatedAttachment_AllowsVideoAndOmittedSize(t *testing.T) {
	require.True(t, validFederatedAttachment(v1.MediaItem{
		MediaID: "img1@lxq.info", MimeType: "Image/PNG", Size: 0,
	}))
	require.True(t, validFederatedAttachment(v1.MediaItem{
		MediaID: "vid1@lxq.info", MimeType: "video/webm", Size: 45 << 20,
	}))
	require.False(t, validFederatedAttachment(v1.MediaItem{
		MediaID: "img-too-big@lxq.info", MimeType: "image/png", Size: (10 << 20) + 1,
	}))
	require.False(t, validFederatedAttachment(v1.MediaItem{
		MediaID: "vid-too-big@lxq.info", MimeType: "video/mp4", Size: (50 << 20) + 1,
	}))
}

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

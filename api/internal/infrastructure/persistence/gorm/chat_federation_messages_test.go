package gorm

import (
	"encoding/json"
	"testing"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/stretchr/testify/require"
)

func TestFederationBody_MediaAndSticker(t *testing.T) {
	t.Run("纯图片消息不把 fallback_text 混进正文", func(t *testing.T) {
		raw := json.RawMessage(`{"items":[{"media_id":"lxq-4dc485ed-925b-4366-ba40-c0cfc8ee123d@lxq.info","mime_type":"image/png","size":40738}]}`)
		body, msgType, err := federationBody(v1.EventMessageMedia, raw, "[图片]")
		require.NoError(t, err)
		require.Equal(t, "image", msgType)
		require.Empty(t, body)
	})

	t.Run("带配文图片消息保留转义后的配文", func(t *testing.T) {
		raw := json.RawMessage(`{"items":[{"media_id":"lxq-4dc485ed-925b-4366-ba40-c0cfc8ee123d@lxq.info","mime_type":"image/png","size":40738}],"caption":"看这张图"}`)
		body, msgType, err := federationBody(v1.EventMessageMedia, raw, "[图片] 看这张图")
		require.NoError(t, err)
		require.Equal(t, "image", msgType)
		require.Equal(t, "看这张图", body)
	})

	t.Run("无合法媒体条目时退化为文本回退", func(t *testing.T) {
		raw := json.RawMessage(`{"items":[{"media_id":"bad id","mime_type":"application/pdf","size":100}]}`)
		body, msgType, err := federationBody(v1.EventMessageMedia, raw, "[附件]")
		require.NoError(t, err)
		require.Equal(t, "text", msgType)
		require.Equal(t, "［附件]", body)
	})

	t.Run("对端普通贴纸不残留回退文案", func(t *testing.T) {
		raw := json.RawMessage(`{"sticker_id":"wave","media_id":"lxq-sticker-1@lxq.info","mime_type":"image/webp"}`)
		body, msgType, err := federationBody(v1.EventExtSticker, raw, "[贴纸] wave")
		require.NoError(t, err)
		require.Equal(t, "image", msgType)
		require.Empty(t, body)
	})

	t.Run("Violet 表情贴纸保留内联图片占位符", func(t *testing.T) {
		raw := json.RawMessage(`{"sticker_id":"sticker-688f6368-84ba-5041-9ac1-5905cb9085ee","media_id":"sticker-688f6368-84ba-5041-9ac1-5905cb9085ee@peer.example","mime_type":"image/png"}`)
		body, msgType, err := federationBody(v1.EventExtSticker, raw, "[贴纸] 你好呀")
		require.NoError(t, err)
		require.Equal(t, "image", msgType)
		require.Equal(t, "![img:sticker-688f6368-84ba-5041-9ac1-5905cb9085ee@peer.example]", body)
	})
}

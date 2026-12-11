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

	t.Run("图文混排标准 alt 表情标记在入站还原为内联表情图片", func(t *testing.T) {
		raw := json.RawMessage(`{"items":[{"media_id":"emoji-0a459008-b96d-5e5d-8ca5-35b638f7ace5@peer.example","mime_type":"image/png","size":1200,"alt":"tv_可爱"}],"caption":"哈哈:tv_可爱:真好看:tv_可爱:"}`)
		body, msgType, err := federationBody(v1.EventMessageMedia, raw, "哈哈:tv_可爱:真好看:tv_可爱:")
		require.NoError(t, err)
		require.Equal(t, "image", msgType)
		require.Equal(t, "哈哈![img:emoji-0a459008-b96d-5e5d-8ca5-35b638f7ace5@peer.example]真好看![img:emoji-0a459008-b96d-5e5d-8ca5-35b638f7ace5@peer.example]", body)
	})

	t.Run("兼容旧版 :violet.emoji-uuid: 标记且不误替换普通图片 alt", func(t *testing.T) {
		raw := json.RawMessage(`{"items":[{"media_id":"emoji-0a459008-b96d-5e5d-8ca5-35b638f7ace5@peer.example","mime_type":"image/png","size":1200,"alt":"tv_可爱"},{"media_id":"photo-1@peer.example","mime_type":"image/png","size":2048,"alt":"photo"}],"caption":"旧版:violet.emoji-0a459008-b96d-5e5d-8ca5-35b638f7ace5: 普通:photo:"}`)
		body, msgType, err := federationBody(v1.EventMessageMedia, raw, "fallback")
		require.NoError(t, err)
		require.Equal(t, "image", msgType)
		require.Equal(t, "旧版![img:emoji-0a459008-b96d-5e5d-8ca5-35b638f7ace5@peer.example] 普通:photo:", body)
	})
}

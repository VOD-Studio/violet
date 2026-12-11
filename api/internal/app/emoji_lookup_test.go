package app

import (
	"testing"

	"github.com/stretchr/testify/require"

	domainemoji "violet-api/internal/domain/emoji"
)

func TestResolveSystemEmojis_PriorityAndDefaultAliasCompat(t *testing.T) {
	defaultGroup := domainemoji.ReconstructEmojiGroup(
		25, "默认表情", "system", "", -100, true, domainemoji.GroupTypeImage,
		[]domainemoji.Emoji{
			domainemoji.ReconstructEmoji(790, 25, "[默认_点赞]", "/emoji-defaults/1f44d.svg", "", "", "👍", 1, domainemoji.ReconstructEmojiMeta("点赞", 1, 0)),
			domainemoji.ReconstructEmoji(854, 25, "[默认_小丑]", "/emoji-defaults/1f921.svg", "", "", "🤡", 65, domainemoji.ReconstructEmojiMeta("小丑", 1, 0)),
		},
		domainemoji.ReconstructEmojiMeta("", 1, 0),
	)

	biliGroup := domainemoji.ReconstructEmojiGroup(
		2, "小黄脸", "bilibili", "", 2, true, domainemoji.GroupTypeImage,
		[]domainemoji.Emoji{
			domainemoji.ReconstructEmoji(62, 2, "[点赞]", "/uploads/emojis/bili-like.png", "", "", "", 1, domainemoji.ReconstructEmojiMeta("", 1, 0)),
			domainemoji.ReconstructEmoji(63, 2, "[重名测试]", "/uploads/emojis/bili-first.png", "", "", "", 2, domainemoji.ReconstructEmojiMeta("", 1, 0)),
		},
		domainemoji.ReconstructEmojiMeta("", 1, 0),
	)
	laterGroup := domainemoji.ReconstructEmojiGroup(
		7, "喵", "bilibili", "", 7, true, domainemoji.GroupTypeImage,
		[]domainemoji.Emoji{
			domainemoji.ReconstructEmoji(458, 7, "[重名测试]", "/uploads/emojis/later-dup.png", "", "", "", 1, domainemoji.ReconstructEmojiMeta("", 1, 0)),
		},
		domainemoji.ReconstructEmojiMeta("", 1, 0),
	)
	got := resolveSystemEmojis(
		[]*domainemoji.EmojiGroup{defaultGroup, biliGroup, laterGroup},
		map[string]bool{
			"[默认_点赞]": true,
			"[点赞]":    true,
			"[默认_小丑]": true,
			"[小丑]":    true,
			"[重名测试]":  true,
		},
	)

	require.Equal(t, "/emoji-defaults/1f44d.svg", got["[默认_点赞]"].URL)
	require.Equal(t, "/uploads/emojis/bili-like.png", got["[点赞]"].URL, "被小黄脸占用的短名应继续解析为小黄脸")
	require.Equal(t, "/emoji-defaults/1f921.svg", got["[默认_小丑]"].URL)
	require.Equal(t, "/emoji-defaults/1f921.svg", got["[小丑]"].URL, "未冲突的默认表情历史短名应保持兼容")
	require.Equal(t, "/uploads/emojis/bili-first.png", got["[重名测试]"].URL, "跨组意外重名应保留高优先级先出现项")
}

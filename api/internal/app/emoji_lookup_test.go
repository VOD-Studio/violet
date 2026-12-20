package app

import (
	"context"
	"testing"

	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"violet-api/internal/application/mocks"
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

func TestResolveSystemEmojis_CombinablePropagation(t *testing.T) {
	biliCombinableGroup := domainemoji.ReconstructEmojiGroup(
		6, "2025年度表情", "bilibili", "", 6, true, domainemoji.GroupTypeImage,
		[]domainemoji.Emoji{
			domainemoji.ReconstructEmoji(
				101, 6, "[25年度表情包_一]", "/uploads/emojis/cat-head.png", "", "", "", 1,
				domainemoji.ReconstructEmojiMeta("一", domainemoji.SizeLarge, domainemoji.TypeCombinable),
			),
		},
		domainemoji.ReconstructEmojiMeta("", domainemoji.SizeSmall, 0),
	)
	customCombinableGroup := domainemoji.ReconstructEmojiGroup(
		30, "自制拼接包", "system", "", 30, true, domainemoji.GroupTypeImage,
		[]domainemoji.Emoji{
			domainemoji.ReconstructEmoji(
				201, 30, "[拼图_左]", "/uploads/emojis/left.png", "", "", "", 1,
				domainemoji.ReconstructEmojiMeta("", domainemoji.SizeLarge, 0),
			),
		},
		domainemoji.ReconstructEmojiMeta("", domainemoji.SizeLarge, 0).WithCombinable(true),
	)

	got := resolveSystemEmojis(
		[]*domainemoji.EmojiGroup{biliCombinableGroup, customCombinableGroup},
		map[string]bool{"[25年度表情包_一]": true, "[拼图_左]": true},
	)

	require.True(t, got["[25年度表情包_一]"].Combinable)
	require.True(t, got["[拼图_左]"].Combinable)
}

func TestEmojiLookupAdapter_DisabledGroupStillRendersHistory(t *testing.T) {
	repo := new(mocks.MockEmojiGroupRepository)
	disabled := domainemoji.ReconstructEmojiGroup(
		3, "季节", "custom", "", 1, false, domainemoji.GroupTypeImage,
		[]domainemoji.Emoji{
			domainemoji.ReconstructEmoji(31, 3, "[peach]", "/uploads/emojis/peach.png", "", "", "", 1, domainemoji.ReconstructEmojiMeta("", 2, 0)),
			domainemoji.ReconstructEmoji(32, 3, "[shared]", "/uploads/emojis/off.png", "", "", "", 2, domainemoji.ReconstructEmojiMeta("", 1, 0)),
		},
		domainemoji.ReconstructEmojiMeta("", 2, 0),
	)
	enabled := domainemoji.ReconstructEmojiGroup(
		4, "小猫", "custom", "", 2, true, domainemoji.GroupTypeImage,
		[]domainemoji.Emoji{
			domainemoji.ReconstructEmoji(41, 4, "[shared]", "/uploads/emojis/on.png", "", "", "", 1, domainemoji.ReconstructEmojiMeta("", 1, 0)),
		},
		domainemoji.ReconstructEmojiMeta("", 1, 0),
	)
	repo.On("FindAll", mock.Anything, false).Return([]*domainemoji.EmojiGroup{disabled, enabled}, nil)

	comments := &emojiLookupAdapter{repo: repo}
	got, err := comments.FindByNames(context.Background(), []string{"[peach]", "[shared]"})
	require.NoError(t, err)
	require.Equal(t, "/uploads/emojis/peach.png", got["[peach]"].URL, "停用包的表情仍要显示在历史评论里")
	require.Equal(t, 2, got["[peach]"].Size)
	require.Equal(t, "/uploads/emojis/on.png", got["[shared]"].URL, "同名时启用分组优先")

	tweets := &tweetEmojiLookupAdapter{repo: repo}
	tgot, err := tweets.FindByNames(context.Background(), []string{"[peach]"})
	require.NoError(t, err)
	require.Equal(t, "/uploads/emojis/peach.png", tgot["[peach]"].URL)
}

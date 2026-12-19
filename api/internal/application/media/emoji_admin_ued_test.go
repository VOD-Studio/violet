package media

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"violet-api/internal/application/mocks"
	domainemoji "violet-api/internal/domain/emoji"
)

func TestSetGroupSize_CascadesToImageEmojis(t *testing.T) {
	repo := new(mocks.MockEmojiGroupRepository)
	svc := NewEmojiService(repo, "", "", nil, nil)
	g := domainemoji.ReconstructEmojiGroup(7, "小猫", domainemoji.SourceCustom, "", 1, true,
		domainemoji.GroupTypeImage, nil, domainemoji.ReconstructEmojiMeta("", domainemoji.SizeSmall, 0))
	small := domainemoji.ReconstructEmoji(1, 7, "[cat_hi]", "/a.png", "", "", "", 1,
		domainemoji.ReconstructEmojiMeta("hi", domainemoji.SizeSmall, domainemoji.TypeNormal))
	already := domainemoji.ReconstructEmoji(2, 7, "[cat_lol]", "/b.png", "", "", "", 2,
		domainemoji.ReconstructEmojiMeta("", domainemoji.SizeLarge, domainemoji.TypeNormal))
	repo.On("FindByID", mock.Anything, int32(7)).Return(g, nil)
	repo.On("FindEmojisByGroup", mock.Anything, int32(7)).Return([]domainemoji.Emoji{small, already}, nil)
	var savedGroup *domainemoji.EmojiGroup
	var saved []domainemoji.Emoji
	repo.On("SaveGroupWithEmojis", mock.Anything, mock.Anything, mock.Anything).Return(nil).Run(func(args mock.Arguments) {
		savedGroup = args.Get(1).(*domainemoji.EmojiGroup)
		saved = args.Get(2).([]domainemoji.Emoji)
	})

	require.NoError(t, svc.SetGroupSize(context.Background(), 7, 2))
	assert.Equal(t, domainemoji.SizeLarge, savedGroup.Meta().Size())
	require.Len(t, saved, 1, "已是贴纸的表情不必重写")
	assert.Equal(t, int32(1), saved[0].ID())
	assert.Equal(t, domainemoji.SizeLarge, saved[0].Meta().Size())
	assert.Equal(t, "hi", saved[0].Meta().Alias(), "别名与类型保持不变")
	assert.Equal(t, domainemoji.TypeNormal, saved[0].Meta().Type())
	repo.AssertNotCalled(t, "Save", mock.Anything, mock.Anything)
	repo.AssertNotCalled(t, "SaveEmoji", mock.Anything, mock.Anything)
}

func TestSetGroupSize_SaveFailureReturnsError(t *testing.T) {
	repo := new(mocks.MockEmojiGroupRepository)
	svc := NewEmojiService(repo, "", "", nil, nil)
	g := domainemoji.ReconstructEmojiGroup(7, "小猫", domainemoji.SourceCustom, "", 1, true,
		domainemoji.GroupTypeImage, nil, domainemoji.ReconstructEmojiMeta("", domainemoji.SizeSmall, 0))
	small := domainemoji.ReconstructEmoji(1, 7, "[cat_hi]", "/a.png", "", "", "", 1,
		domainemoji.ReconstructEmojiMeta("", domainemoji.SizeSmall, domainemoji.TypeNormal))
	repo.On("FindByID", mock.Anything, int32(7)).Return(g, nil)
	repo.On("FindEmojisByGroup", mock.Anything, int32(7)).Return([]domainemoji.Emoji{small}, nil)
	repo.On("SaveGroupWithEmojis", mock.Anything, mock.Anything, mock.Anything).Return(assert.AnError)

	assert.ErrorIs(t, svc.SetGroupSize(context.Background(), 7, 2), assert.AnError)
}

func TestSetGroupSize_RejectsUnknownSize(t *testing.T) {
	repo := new(mocks.MockEmojiGroupRepository)
	svc := NewEmojiService(repo, "", "", nil, nil)
	assert.Error(t, svc.SetGroupSize(context.Background(), 7, 3))
	repo.AssertNotCalled(t, "FindByID", mock.Anything, mock.Anything)
}

func TestSetGroupSize_TextGroupLeavesEmojis(t *testing.T) {
	repo := new(mocks.MockEmojiGroupRepository)
	svc := NewEmojiService(repo, "", "", nil, nil)
	g := domainemoji.ReconstructEmojiGroup(9, "颜文字", domainemoji.SourceCustom, "", 1, true,
		domainemoji.GroupTypeText, nil, domainemoji.EmojiMeta{})
	repo.On("FindByID", mock.Anything, int32(9)).Return(g, nil)
	repo.On("SaveGroupWithEmojis", mock.Anything, mock.Anything, []domainemoji.Emoji(nil)).Return(nil)

	require.NoError(t, svc.SetGroupSize(context.Background(), 9, 1))
	repo.AssertNotCalled(t, "FindEmojisByGroup", mock.Anything, mock.Anything)
}

func TestUpdateEmoji_NameIsLocked(t *testing.T) {
	repo := new(mocks.MockEmojiGroupRepository)
	svc := NewEmojiService(repo, "", "", nil, nil)
	original := domainemoji.ReconstructEmoji(1, 10, "[保佑]", "/e.png", "", "", "", 1, domainemoji.EmojiMeta{})
	repo.On("FindEmojiByID", mock.Anything, int32(1)).Return(original, nil)

	err := svc.UpdateEmoji(context.Background(), UpdateEmojiInput{ID: 1, Name: "[新名字]", URL: "/e.png"})
	assert.ErrorIs(t, err, ErrEmojiNameLocked)
	repo.AssertNotCalled(t, "SaveEmoji", mock.Anything, mock.Anything)

	var saved domainemoji.Emoji
	repo.On("SaveEmoji", mock.Anything, mock.Anything).Return(1, nil).Run(func(args mock.Arguments) {
		saved = args.Get(1).(domainemoji.Emoji)
	})
	require.NoError(t, svc.UpdateEmoji(context.Background(), UpdateEmojiInput{ID: 1, URL: "/new.png"}))
	assert.Equal(t, "[保佑]", saved.Name(), "省略名称时保留原短码")
	assert.Equal(t, "/new.png", saved.URL())
}

func TestGetRenderCatalog_IncludesDisabledAfterEnabled(t *testing.T) {
	repo := new(mocks.MockEmojiGroupRepository)
	svc := NewEmojiService(repo, "", "", nil, nil)
	off := domainemoji.ReconstructEmojiGroup(1, "停用", domainemoji.SourceCustom, "", 1, false,
		domainemoji.GroupTypeImage, nil, domainemoji.EmojiMeta{})
	on := domainemoji.ReconstructEmojiGroup(2, "启用", domainemoji.SourceCustom, "", 2, true,
		domainemoji.GroupTypeImage, nil, domainemoji.EmojiMeta{})
	repo.On("FindAll", mock.Anything, false).Return([]*domainemoji.EmojiGroup{off, on}, nil)

	got, err := svc.GetRenderCatalog(context.Background())
	require.NoError(t, err)
	require.Len(t, got, 2)
	assert.Equal(t, "启用", got[0].Name)
	assert.Equal(t, "停用", got[1].Name)
}

func TestUpdateGroup_KeepsCurrentSize(t *testing.T) {
	repo := new(mocks.MockEmojiGroupRepository)
	svc := NewEmojiService(repo, "", "", nil, nil)
	g := domainemoji.ReconstructEmojiGroup(7, "小猫", domainemoji.SourceCustom, "", 1, true,
		domainemoji.GroupTypeImage, nil, domainemoji.ReconstructEmojiMeta("", domainemoji.SizeLarge, 0))
	repo.On("FindByID", mock.Anything, int32(7)).Return(g, nil)
	var saved *domainemoji.EmojiGroup
	repo.On("Save", mock.Anything, mock.Anything).Return(7, nil).Run(func(args mock.Arguments) {
		saved = args.Get(1).(*domainemoji.EmojiGroup)
	})

	// 表单还拿着改尺寸前的旧值（小表情），保存其他字段时不能把档位写回去
	err := svc.UpdateGroup(context.Background(), UpdateGroupInput{
		ID:   7,
		Meta: &EmojiMetaDTO{Size: int(domainemoji.SizeSmall), Combinable: true},
	})
	require.NoError(t, err)
	require.NotNil(t, saved)
	assert.Equal(t, domainemoji.SizeLarge, saved.Meta().Size(), "尺寸沿用分组当前档位")
	assert.True(t, saved.Meta().Combinable(), "其他 meta 字段照常更新")
}

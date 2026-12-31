package gorm

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/upload"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// racingRefs 在第一次登记引用之前先让另一个请求完成。
type racingRefs struct {
	*MediaReferenceRepository
	first func()
}

func (r *racingRefs) SyncOwnerField(ctx context.Context, src upload.ReferenceSource, target upload.ReferenceTarget, reason string) error {
	if first := r.first; first != nil {
		r.first = nil
		first()
	}
	return r.MediaReferenceRepository.SyncOwnerField(ctx, src, target, reason)
}

func TestChatVideoQualityIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	owner, friend := preseedAuthor(t, db), preseedAuthor(t, db)
	now := time.Now()
	refs := &racingRefs{MediaReferenceRepository: NewMediaReferenceRepository(db, "/uploads/")}
	notifier := &recordingChatNotifier{}
	svc := appchat.NewService(NewChatRepository(db), NewUserRepository(db), NewFileRepository(db), notifier, appchat.NoopPushSender{}, "", func() time.Time { return now }, nil, nil, nil, nil).WithMediaRefs(refs)
	id := func(value string) shared.ID {
		parsed, err := shared.ParseID(value)
		require.NoError(t, err)
		return parsed
	}
	video := func(user shared.ID, name string) shared.ID {
		file := preseedGalleryFile(t, db, user, name)
		require.NoError(t, db.Model(&model.File{}).Where("id = ?", file.UUID()).Updates(map[string]any{"mime_type": "video/mp4", "purpose": "chat"}).Error)
		return file
	}
	conversation, err := svc.CreateConversation(ctx, appchat.CreateConversationInput{UserID: owner, Kind: chat.ConversationRoom, Title: "湖边", ParticipantIDs: []shared.ID{friend}})
	require.NoError(t, err)
	room := id(conversation.ID)
	send := func(key string, media shared.ID, qualities ...chat.VideoQuality) (appchat.MessageDTO, error) {
		return svc.SendMessage(ctx, appchat.SendMessageInput{UserID: owner, ConversationID: room, Type: chat.MessageVideo, MediaIDs: []shared.ID{media}, VideoQualities: qualities, IdempotencyKey: key})
	}
	read := func(user shared.ID) []appchat.VideoQualityDTO {
		page, err := svc.ListMessages(ctx, user, room, "", 20)
		require.NoError(t, err)
		return page.Items[0].Media[0].Qualities
	}
	labels := func(items []appchat.VideoQualityDTO) (out []string) {
		for _, item := range items {
			label := item.Quality
			if item.URL == "" {
				label += "…"
			}
			out = append(out, label)
		}
		return out
	}

	main, small := video(owner, "main.mp4"), video(owner, "small.mp4")
	_, err = send("bad", main, chat.Video480p, chat.Video720p)
	require.Error(t, err, "补的只能比发出的更省流量")
	sent, err := send("clip", main, chat.VideoOriginal, chat.Video720p, chat.Video480p)
	require.NoError(t, err)
	assert.Equal(t, []string{"original", "720p…", "480p…"}, labels(sent.Media[0].Qualities))
	assert.Equal(t, sent.Media[0].URL, sent.Media[0].Qualities[0].URL)

	in := appchat.VideoQualityInput{UserID: owner, ConversationID: room, MessageID: id(sent.ID), Quality: chat.Video480p}
	stranger := in
	stranger.UserID = friend
	require.Error(t, svc.AttachVideoQuality(ctx, stranger, video(friend, "other.mp4")), "别人不能补")
	require.NoError(t, svc.AttachVideoQuality(ctx, in, small))
	require.NoError(t, svc.AttachVideoQuality(ctx, in, small), "重试不报错")
	require.Error(t, svc.AttachVideoQuality(ctx, in, main), "不能换掉传好的")
	assert.Equal(t, []string{"original", "720p…", "480p"}, labels(read(friend)))
	assert.Equal(t, 1, galleryRefCount(t, db, small))
	_, err = refs.ReconcileAll(ctx)
	require.NoError(t, err)
	assert.Equal(t, 1, galleryRefCount(t, db, small), "全站核对不会把它当成没用的文件")

	// 转发只带传好的。
	saved, err := svc.CollectMessage(ctx, friend, room, id(sent.ID))
	require.NoError(t, err)
	assert.Equal(t, []string{"original", "480p"}, labels(saved.Media[0].Qualities))
	assert.Equal(t, 2, galleryRefCount(t, db, small))

	now = now.Add(time.Hour)
	assert.Equal(t, []string{"original", "480p"}, labels(read(friend)), "发的人离开后不再说还在传")
	drop := in
	drop.Quality = chat.Video720p
	require.NoError(t, svc.DropVideoQuality(ctx, drop))
	require.Error(t, svc.AttachVideoQuality(ctx, drop, small), "放弃的不能再补")
	require.Error(t, svc.DropVideoQuality(ctx, in), "传好的不能放弃")

	require.NoError(t, svc.DeleteMessage(ctx, owner, room, id(sent.ID), false))
	assert.Equal(t, 1, galleryRefCount(t, db, small), "撤回后只剩收藏里的那条")
	require.Error(t, svc.AttachVideoQuality(ctx, in, small))

	raced, err := send("race", main, chat.Video720p, chat.Video480p)
	require.NoError(t, err)
	in.MessageID = id(raced.ID)
	winner, loser := video(owner, "winner.mp4"), video(owner, "loser.mp4")
	refs.first = func() { require.NoError(t, svc.AttachVideoQuality(ctx, in, winner)) }
	require.Error(t, svc.AttachVideoQuality(ctx, in, loser))
	assert.Equal(t, 1, galleryRefCount(t, db, winner), "抢先的那份仍然保留")
	assert.Equal(t, 0, galleryRefCount(t, db, loser))
}

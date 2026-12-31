package mofubot

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/rs/zerolog/log"

	appchat "violet-api/internal/application/chat"
	appmedia "violet-api/internal/application/media"
	apppost "violet-api/internal/application/post"
	apptweet "violet-api/internal/application/tweet"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	domaintweet "violet-api/internal/domain/tweet"
	"violet-api/internal/middleware"
)

// 以 MofuBot 自己的账号发布内容的功能名称。
const (
	PublishTweet = "publish_own_tweet"
	PublishPost  = "publish_own_post"
)

// CardKind 一种可以在聊天中用卡片分享的内容，字段与接入协议一致。
type CardKind struct {
	Type        string `json:"type"`
	Title       string `json:"title"`
	Description string `json:"description"`
}

// Cards 本站支持的分享卡片，发送方法见 setCard。
var Cards = []CardKind{
	{Type: "song", Title: "歌曲", Description: "可以直接播放的歌曲。id 是 get_music_songs_search 或歌单接口返回的歌曲 id"},
	{Type: "tweet", Title: "推文", Description: "站内推文。id 是推文的 id，也就是 /tweets/ 后面的部分"},
}

func setCard(in *appchat.SendMessageInput, card Card) (err error) {
	switch card.Type {
	case "song":
		in.Type, in.MusicTrackID = domainchat.MessageMusicShare, card.ID
	case "tweet":
		in.Type = domainchat.MessageTweetShare
		in.SharedTweetID, err = shared.ParseID(card.ID)
	default:
		err = fmt.Errorf("没有名为 %s 的卡片", card.Type)
	}
	return err
}

// publish 以自动账号发布内容。账号停用或被吊销后不再发布。
func (r *Rooms) publish(ctx context.Context, call Call) Result {
	bot, err := r.account(ctx)
	if err != nil {
		return publishFailure(err)
	}
	if bot == nil {
		return failure("account_disabled", "MofuBot 的账号已停用")
	}
	var in struct {
		Title   string   `json:"title"`
		Content string   `json:"content"`
		Excerpt string   `json:"excerpt"`
		Tags    []string `json:"tags"`
	}
	if err := json.Unmarshal(call.Arguments, &in); err != nil {
		return failure("invalid_arguments", "参数格式不正确")
	}
	in.Title, in.Content = strings.TrimSpace(in.Title), strings.TrimSpace(in.Content)
	if in.Content == "" {
		return failure("invalid_arguments", "正文不能为空")
	}
	images := call.Images[:min(len(call.Images), domaintweet.MaxImages)]
	switch call.Function {
	case PublishTweet:
		return r.publishTweet(ctx, bot, call.ID, in.Content, images)
	case PublishPost:
		if in.Title == "" {
			return failure("invalid_arguments", "标题不能为空")
		}
		return r.publishPost(ctx, bot, apppost.CreateInput{
			AuthorID: bot.UserID().String(), Title: in.Title, ContentMD: in.Content, Excerpt: strings.TrimSpace(in.Excerpt), Tags: in.Tags[:min(len(in.Tags), 5)],
		}, images)
	}
	return failure("unknown_function", "网站没有开放该功能")
}

func (r *Rooms) publishTweet(ctx context.Context, bot *domainchat.Bot, callID, content string, images []string) Result {
	if n := domaintweet.WeightedLength(content); n > domaintweet.MaxWeightedLength {
		return failure("invalid_arguments", fmt.Sprintf("推文最多 %d 权重字符，现在有 %d", domaintweet.MaxWeightedLength, n))
	}
	urls, err := r.saveAll(ctx, bot, images, r.Media.SaveBotTweetImage)
	if err != nil {
		return publishFailure(err)
	}
	tweet, err := r.Tweets.Create(ctx, apptweet.CreateInput{AuthorID: bot.UserID().String(), Content: content, Images: urls, ClientRequestID: messageID(callID)})
	if err != nil {
		return publishFailure(err)
	}
	return published(tweet.ID, "/tweets/"+tweet.ID)
}

func (r *Rooms) publishPost(ctx context.Context, bot *domainchat.Bot, in apppost.CreateInput, images []string) Result {
	urls, err := r.saveAll(ctx, bot, images, func(ctx context.Context, file appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error) {
		return r.Media.SavePostImage(ctx, appmedia.SavePostImageInput{OwnerID: file.OwnerID, OriginalName: file.OriginalName, Data: file.Data})
	})
	if err != nil {
		return publishFailure(err)
	}
	for i, url := range urls {
		if i == 0 {
			in.CoverImage = url
			continue
		}
		in.ContentMD += "\n\n![配图](" + url + ")"
	}
	// 文章服务按当前用户判断能否发布，这里的当前用户就是自动账号，只能操作它自己的文章。
	ctx = context.WithValue(ctx, middleware.UserIDKey, in.AuthorID)
	post, err := r.Posts.Create(ctx, in)
	if err != nil {
		return publishFailure(err)
	}
	if err := r.Posts.Publish(ctx, post.ID); err != nil {
		if undo := r.Posts.Delete(context.WithoutCancel(ctx), post.ID); undo != nil {
			log.Warn().Err(undo).Str("post_id", post.ID).Msg("清理没有发布成功的 MofuBot 文章失败")
		}
		return publishFailure(err)
	}
	return published(post.ID, "/blog/"+post.Slug)
}

func (r *Rooms) saveAll(ctx context.Context, bot *domainchat.Bot, images []string, save func(context.Context, appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error)) ([]string, error) {
	urls := make([]string, 0, len(images))
	for _, image := range images {
		file, err := attachment(ctx, bot, image, r.Pictures.Compress)
		if err != nil {
			return nil, err
		}
		saved, err := save(ctx, file)
		if err != nil {
			return nil, err
		}
		urls = append(urls, saved.URL)
	}
	return urls, nil
}

func published(id, url string) Result {
	content, _ := json.Marshal(map[string]string{"id": id, "url": url})
	return Result{Status: "ok", Content: content}
}

// publishFailure 只把业务错误的说明交给 MofuBot，其余细节留在日志。
func publishFailure(err error) Result {
	var rejected *shared.DomainError
	if errors.As(err, &rejected) && rejected.Code != shared.CodeInternal {
		return failure("rejected_by_site", rejected.Message)
	}
	log.Warn().Err(err).Msg("MofuBot 发布内容失败")
	return failure("internal", "网站发布时出错")
}

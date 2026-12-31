package mofubot

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/rs/zerolog/log"

	appchat "violet-api/internal/application/chat"
	appdiary "violet-api/internal/application/diary"
	appmedia "violet-api/internal/application/media"
	apppost "violet-api/internal/application/post"
	appseries "violet-api/internal/application/series"
	apptweet "violet-api/internal/application/tweet"
	domainchat "violet-api/internal/domain/chat"
	domaindiary "violet-api/internal/domain/diary"
	domainpost "violet-api/internal/domain/post"
	domainseries "violet-api/internal/domain/series"
	"violet-api/internal/domain/shared"
	domaintweet "violet-api/internal/domain/tweet"
	"violet-api/internal/middleware"
)

// 以 MofuBot 自己的账号发布与管理内容的功能名称。
const (
	PublishTweet        = "publish_own_tweet"
	PublishDiary        = "publish_own_diary"
	PublishPost         = "publish_own_post"
	CreateSeries        = "create_own_series"
	ListSeries          = "list_own_series"
	AttachSeriesChapter = "attach_own_series_chapter"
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

// publish 以自动账号发布或组织内容。账号停用或被吊销后不再执行。
func (r *Rooms) publish(ctx context.Context, call Call) Result {
	bot, err := r.account(ctx)
	if err != nil {
		return publishFailure(err)
	}
	if bot == nil {
		return failure("account_disabled", "MofuBot 的账号已停用")
	}
	images := call.Images[:min(len(call.Images), domaintweet.MaxImages)]
	switch call.Function {
	case PublishDiary:
		return r.publishDiary(ctx, bot, call.Arguments, images[:min(len(images), domaindiary.MaxImages)])
	case ListSeries:
		return r.listOwnSeries(ctx, bot)
	case CreateSeries:
		return r.createOwnSeries(ctx, bot, call.Arguments, images)
	case AttachSeriesChapter:
		return r.attachOwnSeriesChapter(ctx, bot, call.Arguments)
	case PublishTweet, PublishPost:
		var in struct {
			Title    string   `json:"title"`
			Content  string   `json:"content"`
			Excerpt  string   `json:"excerpt"`
			Tags     []string `json:"tags"`
			SeriesID string   `json:"series_id"`
		}
		if err := json.Unmarshal(call.Arguments, &in); err != nil {
			return failure("invalid_arguments", "参数格式不正确")
		}
		in.Title, in.Content = strings.TrimSpace(in.Title), strings.TrimSpace(in.Content)
		if in.Content == "" {
			return failure("invalid_arguments", "正文不能为空")
		}
		if call.Function == PublishTweet {
			return r.publishTweet(ctx, bot, call.ID, in.Content, images)
		}
		if in.Title == "" {
			return failure("invalid_arguments", "标题不能为空")
		}
		return r.publishPost(ctx, bot, apppost.CreateInput{
			AuthorID: bot.UserID().String(), Title: in.Title, ContentMD: in.Content, Excerpt: strings.TrimSpace(in.Excerpt), Tags: in.Tags[:min(len(in.Tags), 5)],
		}, strings.TrimSpace(in.SeriesID), images)
	}
	return failure("unknown_function", "网站没有开放该功能")
}

func (r *Rooms) publishDiary(ctx context.Context, bot *domainchat.Bot, raw json.RawMessage, images []string) Result {
	if r.Diaries == nil {
		return failure("unavailable", "网站未启用莫芙日记能力")
	}
	var in struct {
		Title     string `json:"title"`
		Content   string `json:"content"`
		Mood      string `json:"mood"`
		DiaryDate string `json:"diary_date"`
	}
	if err := json.Unmarshal(raw, &in); err != nil {
		return failure("invalid_arguments", "参数格式不正确")
	}
	in.Content = strings.TrimSpace(in.Content)
	if in.Content == "" {
		return failure("invalid_arguments", "日记正文不能为空")
	}
	urls, err := r.saveAll(ctx, bot, images, func(ctx context.Context, file appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error) {
		return r.Media.SavePostImage(ctx, appmedia.SavePostImageInput{OwnerID: file.OwnerID, OriginalName: file.OriginalName, Data: file.Data})
	})
	if err != nil {
		return publishFailure(err)
	}
	created, err := r.Diaries.Create(ctx, appdiary.CreateInput{
		AuthorID:  bot.UserID().String(),
		DiaryDate: strings.TrimSpace(in.DiaryDate),
		Title:     strings.TrimSpace(in.Title),
		ContentMD: in.Content,
		Mood:      strings.TrimSpace(in.Mood),
		Images:    urls,
	})
	if err != nil {
		return publishFailure(err)
	}
	return published(created.ID, "/diary/"+created.ID)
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

func (r *Rooms) publishPost(ctx context.Context, bot *domainchat.Bot, in apppost.CreateInput, seriesID string, images []string) Result {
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
	out := map[string]string{"id": post.ID, "url": "/blog/" + post.Slug}
	if seriesID != "" && r.Series != nil {
		detail, err := r.Series.AttachChapters(ctx, seriesID, appseries.AttachInput{
			UserID:  bot.UserID().String(),
			PostIDs: []string{post.ID},
		})
		if err != nil {
			var rejected *shared.DomainError
			if errors.As(err, &rejected) && rejected.Code != shared.CodeInternal {
				out["series_warning"] = "文章已发布，但挂入系列失败：" + rejected.Message
			} else {
				log.Warn().Err(err).Str("post_id", post.ID).Str("series_id", seriesID).Msg("MofuBot 发布文章后挂入系列失败")
				out["series_warning"] = "文章已发布，但挂入系列时网站出错"
			}
		} else {
			out["series_id"] = detail.ID
			out["series_url"] = "/blog/series/" + detail.Slug
		}
	}
	content, _ := json.Marshal(out)
	return Result{Status: "ok", Content: content}
}

func (r *Rooms) listOwnSeries(ctx context.Context, bot *domainchat.Bot) Result {
	if r.Series == nil {
		return failure("unavailable", "网站未启用系列书能力")
	}
	botID := bot.UserID().String()
	type ownSeriesItem struct {
		ID           string `json:"id"`
		Slug         string `json:"slug"`
		Title        string `json:"title"`
		Description  string `json:"description,omitempty"`
		Status       string `json:"status"`
		ChapterCount int64  `json:"chapter_count"`
		URL          string `json:"url"`
	}
	const (
		pageSize = 100
		maxPages = 100
	)
	owned := make([]ownSeriesItem, 0)
	seen := 0
	for page := 1; page <= maxPages; page++ {
		items, total, err := r.Series.ListAdmin(ctx, page, pageSize)
		if err != nil {
			return publishFailure(err)
		}
		if len(items) == 0 {
			break
		}
		for _, item := range items {
			if item.AuthorID != botID {
				continue
			}
			owned = append(owned, ownSeriesItem{
				ID:           item.ID,
				Slug:         item.Slug,
				Title:        item.Title,
				Description:  item.Description,
				Status:       item.Status,
				ChapterCount: item.TotalChapterCount,
				URL:          "/blog/series/" + item.Slug,
			})
		}
		seen += len(items)
		if int64(seen) >= total || len(items) < pageSize {
			break
		}
	}
	content, _ := json.Marshal(map[string]any{"series": owned})
	return Result{Status: "ok", Content: content}
}

func (r *Rooms) createOwnSeries(ctx context.Context, bot *domainchat.Bot, raw json.RawMessage, images []string) Result {
	if r.Series == nil {
		return failure("unavailable", "网站未启用系列书能力")
	}
	var in struct {
		Title       string `json:"title"`
		Slug        string `json:"slug"`
		Description string `json:"description"`
		Publish     *bool  `json:"publish"`
	}
	if err := json.Unmarshal(raw, &in); err != nil {
		return failure("invalid_arguments", "参数格式不正确")
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return failure("invalid_arguments", "系列标题不能为空")
	}
	slug := strings.TrimSpace(strings.ToLower(in.Slug))
	if slug == "" {
		slug = domainpost.GenerateSlug(title)
	}
	if !domainseries.IsValidSlug(slug) {
		return failure("invalid_arguments", "slug 格式不合法：仅允许小写字母、数字和连字符")
	}
	var coverURL string
	if len(images) > 0 {
		urls, err := r.saveAll(ctx, bot, images[:1], func(ctx context.Context, file appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error) {
			return r.Media.SavePostImage(ctx, appmedia.SavePostImageInput{OwnerID: file.OwnerID, OriginalName: file.OriginalName, Data: file.Data})
		})
		if err != nil {
			return publishFailure(err)
		}
		if len(urls) > 0 {
			coverURL = urls[0]
		}
	}
	created, err := r.Series.Create(ctx, appseries.CreateInput{
		UserID:      bot.UserID().String(),
		Title:       title,
		Slug:        slug,
		Description: strings.TrimSpace(in.Description),
		CoverImage:  coverURL,
	})
	if errors.Is(err, appseries.ErrSlugTaken) && strings.TrimSpace(in.Slug) == "" {
		slug = slug + "-" + shared.NewID().String()[:6]
		created, err = r.Series.Create(ctx, appseries.CreateInput{
			UserID:      bot.UserID().String(),
			Title:       title,
			Slug:        slug,
			Description: strings.TrimSpace(in.Description),
			CoverImage:  coverURL,
		})
	}
	if err != nil {
		return publishFailure(err)
	}
	shouldPublish := in.Publish == nil || *in.Publish
	if shouldPublish {
		pub := true
		updated, err := r.Series.Update(ctx, created.ID, appseries.UpdateInput{
			UserID:  bot.UserID().String(),
			Publish: &pub,
		})
		if err != nil {
			return publishFailure(err)
		}
		created = updated
	}
	content, _ := json.Marshal(map[string]string{
		"id":     created.ID,
		"slug":   created.Slug,
		"status": created.Status,
		"url":    "/blog/series/" + created.Slug,
	})
	return Result{Status: "ok", Content: content}
}

func (r *Rooms) attachOwnSeriesChapter(ctx context.Context, bot *domainchat.Bot, raw json.RawMessage) Result {
	if r.Series == nil {
		return failure("unavailable", "网站未启用系列书能力")
	}
	var in struct {
		SeriesID  string   `json:"series_id"`
		PostIDs   []string `json:"post_ids"`
		SectionID string   `json:"section_id"`
	}
	if err := json.Unmarshal(raw, &in); err != nil {
		return failure("invalid_arguments", "参数格式不正确")
	}
	if strings.TrimSpace(in.SeriesID) == "" || len(in.PostIDs) == 0 {
		return failure("invalid_arguments", "series_id 与 post_ids 不能为空")
	}
	detail, err := r.Series.AttachChapters(ctx, strings.TrimSpace(in.SeriesID), appseries.AttachInput{
		UserID:    bot.UserID().String(),
		PostIDs:   in.PostIDs,
		SectionID: strings.TrimSpace(in.SectionID),
	})
	if err != nil {
		return publishFailure(err)
	}
	content, _ := json.Marshal(map[string]any{
		"id":            detail.ID,
		"slug":          detail.Slug,
		"chapter_count": detail.TotalChapterCount,
		"url":           "/blog/series/" + detail.Slug,
	})
	return Result{Status: "ok", Content: content}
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

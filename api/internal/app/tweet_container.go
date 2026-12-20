package app

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"

	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"

	"violet-api/config"
	appcustomemoji "violet-api/internal/application/customemoji"
	appmedia "violet-api/internal/application/media"
	appshared "violet-api/internal/application/shared"
	apptweet "violet-api/internal/application/tweet"
	apptweetreaction "violet-api/internal/application/tweetcommentreaction"
	domainemoji "violet-api/internal/domain/emoji"
	domainimage "violet-api/internal/domain/image"
	"violet-api/internal/domain/shared"
	domaintweet "violet-api/internal/domain/tweet"
	domainupload "violet-api/internal/domain/upload"
	infraimage "violet-api/internal/infrastructure/image"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	"violet-api/internal/infrastructure/tweetfeed"
	"violet-api/internal/infrastructure/xtweet"
	tweethttp "violet-api/internal/interfaces/http/handler/tweet"
	tweetreactionhttp "violet-api/internal/interfaces/http/handler/tweetcommentreaction"
	"violet-api/internal/middleware"
)

type TweetContainer struct {
	TweetHandler     *tweethttp.Handler
	CommentReactions *tweetreactionhttp.Handler
	TweetService     *apptweet.Service
	ExternalService  *apptweet.ExternalService
	// TweetBotHandler 外部 bot 的推文写入面（发布/评论/点赞/删除/媒体）。
	TweetBotHandler *tweethttp.BotHandler
}

func NewTweetContainer(
	db *gorm.DB,
	redisClient *redis.Client,
	cfg *config.Config,
	perm apptweet.TweetPermissionChecker,
	customEmojiSvc *appcustomemoji.Service,
	bus appshared.EventBus,
	policies domainimage.PolicyProvider,
	encoder *infraimage.Encoder,
	linkPrev *LinkPreviewContainer,
	uploadSvc *appmedia.UploadService,
) *TweetContainer {
	tweetRepo := gormrepo.NewTweetRepository(db)
	commentRepo := gormrepo.NewTweetCommentRepository(db)
	userRepo := gormrepo.NewUserRepository(db)
	fileRepo := gormrepo.NewFileRepository(db)
	emojiRepo := gormrepo.NewEmojiGroupRepository(db)
	external := apptweet.NewExternalService(
		gormrepo.NewExternalTweetRepository(db), xtweet.NewFetcher(nil),
		xtweet.NewMediaStore(cfg.UploadDir, cfg.UploadPathPrefix, infraimage.NewProcessor(cfg.UploadDir, cfg.UploadPathPrefix, policies, encoder), nil),
		xtweet.NewPreviewStore(redisClient),
	).WithVideoSource(xtweet.NewVideoSource(nil))
	svc := apptweet.NewService(
		tweetRepo,
		commentRepo,
		userRepo,
		&tweetImageCheckerAdapter{repo: fileRepo},
		&tweetImageMetaAdapter{repo: fileRepo},
		linkPrev.Service,
		perm,
		&tweetEmojiLookupAdapter{repo: emojiRepo, customEmojiSvc: customEmojiSvc},
		bus,
	).WithExternal(external).WithFeed(tweetRepo, tweetfeed.NewStore(redisClient)).WithDetailContextRepository(tweetRepo)
	viewKey := hmac.New(sha256.New, []byte(cfg.ResourceSigningKey))
	_, _ = viewKey.Write([]byte("violet/tweet-views/ip/v1"))
	return &TweetContainer{
		TweetHandler: tweethttp.NewHandler(svc).WithViewIdentity(middleware.HashedIPIdentity(viewKey.Sum(nil))),
		CommentReactions: tweetreactionhttp.NewHandler(apptweetreaction.NewService(
			visibleTweetLookup{svc: svc}, commentRepo, emojiRepo, gormrepo.NewTweetCommentReactionStore(db),
		)),
		TweetService:    svc,
		ExternalService: external,
		TweetBotHandler: tweethttp.NewBotHandler(svc, uploadSvc, cfg.BotMediaMaxBytes),
	}
}

// visibleTweetLookup 让评论回应沿用推文的可见性规则：隐藏推文只对作者与管理员开放。
type visibleTweetLookup struct{ svc *apptweet.Service }

func (l visibleTweetLookup) FindByID(ctx context.Context, id shared.ID) (*domaintweet.Tweet, error) {
	return l.svc.FindVisibleByID(ctx, id)
}

// tweetEmojiLookupAdapter 将系统表情目录与自定义表情 resolver 适配为 tweet.EmojiLookup。
type tweetEmojiLookupAdapter struct {
	repo           domainemoji.EmojiGroupRepository
	customEmojiSvc *appcustomemoji.Service
}

var _ apptweet.EmojiLookup = (*tweetEmojiLookupAdapter)(nil)

func (a *tweetEmojiLookupAdapter) FindByNames(ctx context.Context, names []string) (map[string]apptweet.EmojiRef, error) {
	tokens := appshared.SplitCustomEmojiTokens(names)
	result := make(map[string]apptweet.EmojiRef)
	if len(tokens.IDs) > 0 && a.customEmojiSvc != nil {
		viewerID, _ := shared.ParseID(middleware.GetUserID(ctx))
		refs, err := a.customEmojiSvc.ResolveByIDs(ctx, tokens.IDs, viewerID)
		if err != nil {
			return nil, err
		}
		for id, ref := range refs {
			for _, token := range tokens.TokensByID[id] {
				result[token] = apptweet.EmojiRef{
					URL:           ref.URL,
					CustomEmojiID: id.String(),
					Relation:      string(ref.Relation),
				}
			}
		}
	}
	// 渲染已有内容：停用分组的表情照样显示，同名时启用分组优先
	groups, err := a.repo.FindAll(ctx, false)
	if err != nil {
		return nil, err
	}
	for name, ref := range resolveSystemEmojis(domainemoji.EnabledFirst(groups), tokens.SystemNames) {
		result[name] = apptweet.EmojiRef{
			URL:        ref.URL,
			GifURL:     ref.GifURL,
			Size:       ref.Size,
			Combinable: ref.Combinable,
		}
	}
	return result, nil
}

func (a *tweetEmojiLookupAdapter) ValidateContent(ctx context.Context, content string, viewerID shared.ID) error {
	if a.customEmojiSvc == nil {
		return nil
	}
	return a.customEmojiSvc.ValidateContent(ctx, content, viewerID)
}

// tweetImageCheckerAdapter 将 upload.FileRepository 适配为 TweetImageChecker 端口
// （依赖反转：application/tweet 不感知 upload 域细节，与 mcp.PostService 端口同构）。
type tweetImageCheckerAdapter struct {
	repo domainupload.FileRepository
}

var _ apptweet.TweetImageChecker = (*tweetImageCheckerAdapter)(nil)

var _ apptweet.ImageMetaLookup = (*tweetImageMetaAdapter)(nil)

// tweetImageMetaAdapter 将 upload.FileRepository 适配为 ImageMetaLookup 端口
// （发布时快照图片宽高，与 tweetImageCheckerAdapter 同一依赖、不同用途）。
type tweetImageMetaAdapter struct {
	repo domainupload.FileRepository
}

// FindByURLs 返回 url → [width, height]；文件未记录尺寸或未命中时对应值为 nil / 缺席。
func (a *tweetImageMetaAdapter) FindByURLs(ctx context.Context, urls []string) (map[string][2]*int, error) {
	files, err := a.repo.FindByURLs(ctx, urls)
	if err != nil {
		return nil, err
	}
	meta := make(map[string][2]*int, len(files))
	for _, f := range files {
		meta[f.URL()] = [2]*int{f.Width(), f.Height()}
	}
	return meta, nil
}

// CheckImagesOwnedBy 校验所有 URL 命中就绪文件且归属 authorID。
// 不存在/未就绪/非本人统一报 Forbidden，不区分（不暴露他人文件存在性）。
func (a *tweetImageCheckerAdapter) CheckImagesOwnedBy(ctx context.Context, urls []string, authorID shared.ID) error {
	// 去重：同一图片重复引用不重复校验（也避免命中数与传入数不等长误判）
	uniq := make([]string, 0, len(urls))
	seen := make(map[string]bool, len(urls))
	for _, u := range urls {
		if !seen[u] {
			seen[u] = true
			uniq = append(uniq, u)
		}
	}
	files, err := a.repo.FindByURLs(ctx, uniq)
	if err != nil {
		return err
	}
	if len(files) != len(uniq) {
		return shared.Forbidden("推文图片不存在或不属于当前用户")
	}
	for _, f := range files {
		if !f.OwnerID().Equal(authorID) {
			return shared.Forbidden("推文图片不存在或不属于当前用户")
		}
	}
	return nil
}

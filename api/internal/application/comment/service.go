// Package comment 提供 application 层用例。
package comment

import (
	"context"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/rs/zerolog/log"

	appshared "violet-api/internal/application/shared"
	domain "violet-api/internal/domain/comment"
	domainmod "violet-api/internal/domain/moderation"
	post "violet-api/internal/domain/post"
	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	user "violet-api/internal/domain/user"
)

// codePrefix 匿名评论验证码在 CodeStore 中的场景前缀。
// 与 auth 包的 "verify"（注册验证）/"reset"（密码重置）隔离，
// 保证不同业务的验证码 key 空间不冲突（如 comment:alice@x.com ≠ verify:alice@x.com）。
const codePrefix = "comment"

// replyPreviewLimit 顶层评论列表每条带多少条回复预览。
// 前端首屏无需为每条顶层发独立请求拉预览。「查看全部」走 GET /comments/{id}/replies。
const replyPreviewLimit = 3

// DeletedUserName 已注销用户在评论作者位的占位名（PRD-0034：注销后内容保留，
// 作者不再以原名快照示人）。
const DeletedUserName = "已注销用户"

// 领域错误（映射见 internal/interfaces/http/response/error.go 的 httpStatusForCode）
var (
	// ErrInvalidCode 邮箱验证码错误、已过期、或尝试次数耗尽（5 次错误锁定）。
	// BadRequest → HTTP 400。一次性校验，CodeStore.Verify 内部 Lua 原子删除。
	ErrInvalidCode = shared.BadRequest("验证码错误或已过期")

	// ErrAnonQuotaExceeded 该文章下此匿名身份已留过言。
	// 匿名留言板模式硬约束：每篇文章每个 (ip_hash, email) 仅能评论一次（PRD-0001）。
	// Conflict → HTTP 409。
	ErrAnonQuotaExceeded = shared.Conflict("该文章下你已留过言")
)

// EmailSender 邮件发送端口（application 层端口，不依赖具体 provider）。
//
// 在 comment 包重声明而非 import auth 包的同名接口，避免跨模块耦合；
// Go 结构化接口让 infrastructure/email 的 *Sender（Resend 实现）天然适配。
type EmailSender interface {
	SendVerificationCode(ctx context.Context, email, code string) error
}

// CommentDTO 评论读模型
// AnchorDTO 锚点响应 DTO（CommentDTO.Anchor 的形态，snake_case 外部契约）。
// 自由评论的 Anchor 为 nil（JSON 省略）；批注非 nil。
type AnchorDTO struct {
	BlockID       string `json:"block_id"`
	StartOffset   int    `json:"start_offset"`
	EndOffset     int    `json:"end_offset"`
	SelectedText  string `json:"selected_text"`
	BlockHashSync string `json:"block_text_hash"`
}

// BlockCountDTO 批注按块聚合计数响应
type BlockCountDTO struct {
	BlockID string `json:"block_id"`
	Count   int64  `json:"count"`
	// Authors 该块批注的评论者，按首次批注先后去重；前端据此渲染头像组
	Authors []BlockAuthorDTO `json:"authors"`
	// Ranges 各条批注划线的块内字符区间；整块评论的区间覆盖全块，前端据此不再单独高亮
	Ranges []BlockRangeDTO `json:"ranges"`
}

// BlockRangeDTO 批注划线在块内的字符区间
type BlockRangeDTO struct {
	// Start 起始偏移（块内字符位，0-based）
	Start int `json:"start"`
	// End 结束偏移（块内字符位，exclusive）
	End        int    `json:"end"`
	IsAI       bool   `json:"is_ai"`
	AuthorName string `json:"author_name"`
	// IsAuthor 该划线是否由文章 Owner 本人发出：created_by == post.author_id；匿名恒为 false
	IsAuthor bool `json:"is_author"`
}

// BlockAuthorDTO 批注块上的评论者
type BlockAuthorDTO struct {
	Name string `json:"name"`
	// AvatarURL 空串表示未设置头像，前端回退为首字母头像
	AvatarURL string `json:"avatar_url"`
	// IsAI 是否由 AI 通过 MCP 发表；不代表署名已经验证
	IsAI bool `json:"is_ai"`
}

// EmojiRef 表情映射值（emote map 的 value）。
// 前端渲染 body 中的 [name] 占位符时查此表，优先使用 GifURL。
// Size 携带表情尺寸（1=小 2=大），供前端按尺寸渲染内联表情。
// CustomEmojiID/Relation 仅自定义表情 token 非空，供前端挂右键菜单。
type EmojiRef struct {
	URL           string `json:"url"`
	GifURL        string `json:"gif_url,omitempty"`
	Size          int    `json:"size,omitempty"`
	Combinable    bool   `json:"combinable,omitempty"`
	CustomEmojiID string `json:"custom_emoji_id,omitempty"`
	Relation      string `json:"relation,omitempty"`
}

// EmojiLookup 表情批量查找端口（application 层端口）。
// 评论 toDTO 后解析 body 中的 [name] 占位符，批量查表构建 emote 映射。
// 实现方在 infrastructure 层（adapter 包装 emoji repository）。
type EmojiLookup interface {
	FindByNames(ctx context.Context, names []string) (map[string]EmojiRef, error)
}

// CommentDTO 评论读模型
type CommentDTO struct {
	ID       string `json:"id"`
	PostID   string `json:"post_id"`
	ParentID string `json:"parent_id,omitempty"`
	// ThreadRootID 所属顶层线程，与 ParentID 指向的实际回复目标分开；顶层评论省略。
	ThreadRootID string `json:"thread_root_id,omitempty"`
	// ReplyToName 实际被回复评论的作者昵称，不依赖目标是否位于当前分页或预览中。
	ReplyToName string `json:"reply_to_name,omitempty"`
	Depth       int16  `json:"depth"`
	AuthorName  string `json:"author_name"`
	AvatarURL   string `json:"avatar_url"`
	// AuthorProvider 评论者第三方登录方式（头像角标）："github" / "google"；
	// 密码注册与匿名评论省略。双绑定时 GitHub 优先（见 user.User.OAuthIdentity）。
	AuthorProvider string `json:"author_provider,omitempty"`
	// AuthorProfileURL 第三方主页链接，目前仅 GitHub 有；存量账号未回填
	// github_login 时省略（角标只显图标不可跳）。Google 无公开个人主页恒省略。
	AuthorProfileURL string `json:"author_profile_url,omitempty"`
	// AuthorUsername 评论者站内用户名，前端拼 /users/{username} 个人空间链接；
	// 匿名评论与已注销作者省略。
	AuthorUsername string           `json:"author_username,omitempty"`
	Body           string           `json:"body"`
	Pictures       []domain.Picture `json:"pictures"`
	// Emote 表情映射表。key 为 [name]（含方括号），value 为表情图片 URL。
	// toDTO 后由 enrichEmotes 批量填充。body 中没有 [name] 时为 nil（JSON 省略）。
	Emote map[string]EmojiRef `json:"emote,omitempty"`
	// IsAuthor 该评论是否由文章 Owner 本人发出（运行时：created_by == post.author_id）。
	// 用于前端作者高亮（neon-green/shadcn emerald）。匿名评论恒为 false。
	IsAuthor bool `json:"is_author"`
	// IsAI 是否由 MCP/AI agent 发表。true 时前端展示 AI 徽章与专用头像，不与真人混淆。
	IsAI      bool       `json:"is_ai"`
	Anchor    *AnchorDTO `json:"anchor,omitempty"`
	Status    string     `json:"status"` // 审核状态：pending（待审）/approved（通过）/spam（垃圾）/deleted（已删）
	CreatedAt string     `json:"created_at"`
	// Replies 顶层评论下的回复预览（前 N 条）。仅顶层 DTO 带，回复节点省略。
	// 配合「按需拉回复」分页策略：首屏列表每条顶层带前几条回复预览，
	// 「查看全部」再走 GET /comments/{id}/replies 独立分页。
	Replies []CommentDTO `json:"replies,omitempty"`
	// RepliesTotal 该顶层评论下的回复总数。前端据此决定是否显示「查看全部 xx 条回复」。
	// 仅顶层 DTO 带；Replies 只是预览，总数独立返回。
	RepliesTotal int64 `json:"replies_total,omitempty"`
}

// Service 评论用例服务
type Service struct {
	commentRepo domain.CommentRepository
	// userRepo 富化评论作者第三方登录角标（author_provider/author_profile_url）
	userRepo    user.UserRepository
	articleRepo ArticleLookup
	codeStore   appshared.CodeStore
	emailSender EmailSender
	emojiLookup EmojiLookup
	sitePolicy  SitePolicy
	bus         appshared.EventBus
	mediaRefs   domainupload.ReferenceSyncer
	guard       ModerationGuard
	blacklist   BlacklistWriter
}

// WithMediaRefs 注入权威素材引用同步器，维护评论配图与正文中的本地素材引用。
func (s *Service) WithMediaRefs(syncer domainupload.ReferenceSyncer) *Service {
	s.mediaRefs = syncer
	return s
}

func (s *Service) syncCommentRefs(ctx context.Context, c *domain.Comment) {
	if s.mediaRefs == nil || c == nil {
		return
	}
	cid := c.ID().String()
	title := c.AuthorName() + " 的评论"
	urls := make([]string, 0, len(c.Pictures()))
	for _, p := range c.Pictures() {
		if p.URL != "" {
			urls = append(urls, p.URL)
		}
	}
	if len(urls) > 0 {
		_ = s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
			OwnerType:  domainupload.RefOwnerComment,
			OwnerID:    cid,
			Field:      "pictures",
			Protection: domainupload.RefProtectionActive,
			OwnerTitle: title,
			OwnerHref:  "/admin/comments",
		}, domainupload.ReferenceTarget{URLs: urls}, "")
	}
	if c.Body() != "" {
		_ = s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
			OwnerType:  domainupload.RefOwnerComment,
			OwnerID:    cid,
			Field:      "body",
			Protection: domainupload.RefProtectionActive,
			OwnerTitle: title,
			OwnerHref:  "/admin/comments",
		}, domainupload.ReferenceTarget{Texts: []string{c.Body()}}, "")
	}
}

// ArticleLookup 仅取公开可见文章正文，避免评论用例依赖整个文章仓储。
type ArticleLookup interface {
	FindActiveByID(ctx context.Context, id shared.ID) (*post.Post, error)
}

// SitePolicy 站点级评论策略端口（由 wiring 适配 settings 模块）。
type SitePolicy interface {
	// CommentPolicy 返回评论总开关与是否需人工审核。
	CommentPolicy(ctx context.Context) (enabled bool, moderation bool, err error)
}

// NewService 构造评论用例服务。
//
// userRepo 富化评论作者第三方登录角标，nil 时跳过（匿名评论/密码注册无角标）。
// codeStore 和 emailSender 用于匿名评论的邮箱验证码两步流（PRD-0001）。
// emojiLookup 用于 toDTO 后解析 body 中的 [name] 构建 emote 映射，nil 时跳过。
// sitePolicy 用于 Create 时的开关/审核分流，nil 时按「开评论 + 需审核」兜底。
// articles 供 Create 校验新批注锚点（读当前已发布正文）；nil 时带锚点的创建报内部错误。
func NewService(repo domain.CommentRepository, userRepo user.UserRepository, codeStore appshared.CodeStore, emailSender EmailSender, emojiLookup EmojiLookup, sitePolicy SitePolicy, bus appshared.EventBus, articles ArticleLookup) *Service {
	return &Service{commentRepo: repo, userRepo: userRepo, articleRepo: articles, codeStore: codeStore, emailSender: emailSender, emojiLookup: emojiLookup, sitePolicy: sitePolicy, bus: bus}
}

// AnnotationSummary 按块聚合统计批注数量（轻量，不含正文/回复）。
// 黑洞模式同 ListByPost：匿名 viewer 返回空数组。
func (s *Service) AnnotationSummary(ctx context.Context, postID, viewerUserID, postAuthorID string) ([]BlockCountDTO, error) {
	if viewerUserID == "" {
		return []BlockCountDTO{}, nil
	}
	pid, err := shared.ParseID(postID)
	if err != nil {
		return nil, err
	}
	viewerID, err := shared.ParseID(viewerUserID)
	if err != nil {
		return nil, err
	}
	var authorID *shared.ID
	if postAuthorID != "" {
		if aid, err := shared.ParseID(postAuthorID); err == nil {
			authorID = &aid
		}
	}
	blocks, err := s.commentRepo.CountAnnotationsByBlock(ctx, pid, domain.StatusApproved, &viewerID)
	if err != nil {
		return nil, err
	}
	dtos := make([]BlockCountDTO, 0, len(blocks))
	for _, b := range blocks {
		authors := make([]BlockAuthorDTO, 0, len(b.Authors))
		for _, a := range b.Authors {
			authors = append(authors, BlockAuthorDTO{Name: a.Name, AvatarURL: a.AvatarURL, IsAI: a.IsAI})
		}
		ranges := make([]BlockRangeDTO, 0, len(b.Ranges))
		for _, r := range b.Ranges {
			isAuthor := r.CreatedBy != nil && authorID != nil && *r.CreatedBy == *authorID
			ranges = append(ranges, BlockRangeDTO{Start: r.Start, End: r.End, IsAI: r.IsAI, AuthorName: r.AuthorName, IsAuthor: isAuthor})
		}
		dtos = append(dtos, BlockCountDTO{BlockID: b.BlockID, Count: b.Count, Authors: authors, Ranges: ranges})
	}
	return dtos, nil
}

// AdminCommentDTO 后台管理评论读模型（含所属文章信息、父评论上下文与真实风控命中）
type AdminCommentDTO struct {
	CommentDTO
	PostID    string `json:"post_id"`
	PostTitle string `json:"post_title"`
	PostSlug  string `json:"post_slug"`
	// ParentBody 被回复评论正文（仅回复评论且父评论仍存在时返回，供后台核对对话上下文）
	ParentBody string `json:"parent_body,omitempty"`
	// ModerationHits 提交时真实命中的风控规则列表（无命中时省略）
	ModerationHits []domain.ModerationHit `json:"moderation_hits,omitempty"`
	// HasIPHash / HasEmail 仅告知工作台是否具备一键拉黑条件，不向只读角色暴露明文信息
	HasIPHash bool `json:"has_ip_hash,omitempty"`
	HasEmail  bool `json:"has_email,omitempty"`
}

// latestDefaultLimit / latestMaxLimit 全站最新评论端点（GET /comments/latest）的
// 默认条数与上限。橱窗只取一小把，钳制防大 limit 拖库。
const (
	latestDefaultLimit = 3
	latestMaxLimit     = 10
)

// ListAll 全局评论列表（后台管理，可选状态 + anchor 维度筛选）
//
// status 控制状态筛选；anchorFilter 控制 anchor 维度筛选（自由评论/批注/全部）。
// 两个维度正交，后台审核列表用 anchorFilter 区分批注与自由评论（Issue-0008）。
func (s *Service) ListAll(ctx context.Context, status string, anchorFilter domain.AnchorFilter, page, limit int) ([]AdminCommentDTO, int64, error) {
	result, err := s.commentRepo.FindPageWithPost(ctx, domain.ListFilter{
		Status: status, AnchorFilter: anchorFilter,
	}, shared.PageQuery{Page: page, Limit: limit}.Normalize())
	if err != nil {
		return nil, 0, err
	}
	items := result.Items
	comments := make([]*domain.Comment, 0, len(items))
	for _, cwp := range items {
		comments = append(comments, cwp.Comment)
	}
	dtos := make([]AdminCommentDTO, 0, len(items))
	for _, cwp := range items {
		dtos = append(dtos, AdminCommentDTO{
			CommentDTO:     toDTO(cwp.Comment, nil, ""),
			PostID:         cwp.Post.ID.String(),
			PostTitle:      cwp.Post.Title,
			PostSlug:       cwp.Post.Slug,
			ModerationHits: cwp.Comment.ModerationHits(),
			HasIPHash:      cwp.Comment.IPHash() != "",
			HasEmail:       cwp.Comment.AuthorEmail() != "",
		})
	}
	allComments, err := s.resolveAdminReplyTargets(ctx, dtos, comments)
	if err != nil {
		return nil, 0, err
	}
	if err := s.enrichAdminIdentities(ctx, dtos, allComments); err != nil {
		return nil, 0, err
	}
	if err := s.enrichAdminEmotes(ctx, dtos); err != nil {
		return nil, 0, err
	}
	return dtos, result.Total, nil
}

// ListLatest 全站最新已审核自由评论（顶层），公开橱窗用（首页「尺素」区块）。
//
// 固定口径：approved + 自由评论（不含批注）+ 顶层（回复脱离上下文读不通），
// 关联文章标题/slug 供前端跳转。排序为 created_at 倒序（FindPageWithPost
// 非 ParentID 场景的默认序）。
//
// 与文章页黑洞模式不冲突：黑洞约束的是文章页评论区按 viewer 的可见性（PRD-0001），
// 橱窗是站点公开门面，仅输出已通过审核的评论。
// is_author 恒为 false（橱窗不做作者高亮，与 ListAll 同不查 post.author_id）。
func (s *Service) ListLatest(ctx context.Context, limit int) ([]AdminCommentDTO, error) {
	if limit <= 0 {
		limit = latestDefaultLimit
	}
	if limit > latestMaxLimit {
		limit = latestMaxLimit
	}
	topLevel := domain.DepthFilterTopLevel
	result, err := s.commentRepo.FindPageWithPost(ctx, domain.ListFilter{
		Status:       domain.StatusApproved,
		AnchorFilter: domain.AnchorFilterFree,
		DepthFilter:  &topLevel,
	}, shared.PageQuery{Page: 1, Limit: limit}.Normalize())
	if err != nil {
		return nil, err
	}
	dtos := make([]AdminCommentDTO, 0, len(result.Items))
	for _, cwp := range result.Items {
		// 顶层评论无 parent，reply_to_name 恒空
		dtos = append(dtos, AdminCommentDTO{
			CommentDTO: toDTO(cwp.Comment, nil, ""),
			PostID:     cwp.Post.ID.String(),
			PostTitle:  cwp.Post.Title,
			PostSlug:   cwp.Post.Slug,
		})
	}
	if err := s.enrichAdminEmotes(ctx, dtos); err != nil {
		return nil, err
	}
	return dtos, nil
}

// CountPending 统计待审核评论数量
func (s *Service) CountPending(ctx context.Context) (int64, error) {
	return s.commentRepo.CountPending(ctx)
}

// CountByStatus 按审核状态汇总评论数（支持叠加 anchor 维度筛选）
func (s *Service) CountByStatus(ctx context.Context, anchorFilter domain.AnchorFilter) (domain.StatusCounts, error) {
	return s.commentRepo.CountByStatus(ctx, anchorFilter)
}

// GetDetail 获取评论详情（后台管理，含所属文章与父评论上下文）
func (s *Service) GetDetail(ctx context.Context, id string) (AdminCommentDTO, error) {
	cid, err := shared.ParseID(id)
	if err != nil {
		return AdminCommentDTO{}, err
	}
	cwp, err := s.commentRepo.FindByIDWithPost(ctx, cid)
	if err != nil {
		return AdminCommentDTO{}, err
	}
	adminDTOs := []AdminCommentDTO{{
		CommentDTO:     toDTO(cwp.Comment, nil, ""),
		PostID:         cwp.Post.ID.String(),
		PostTitle:      cwp.Post.Title,
		PostSlug:       cwp.Post.Slug,
		ModerationHits: cwp.Comment.ModerationHits(),
		HasIPHash:      cwp.Comment.IPHash() != "",
		HasEmail:       cwp.Comment.AuthorEmail() != "",
	}}
	allComments, err := s.resolveAdminReplyTargets(ctx, adminDTOs, []*domain.Comment{cwp.Comment})
	if err != nil {
		return AdminCommentDTO{}, err
	}
	if err := s.enrichAdminIdentities(ctx, adminDTOs, allComments); err != nil {
		return AdminCommentDTO{}, err
	}
	if err := s.enrichAdminEmotes(ctx, adminDTOs); err != nil {
		return AdminCommentDTO{}, err
	}
	return adminDTOs[0], nil
}

// ListReplies 列出某顶层评论下的扁平回复（分页 + 排序）。
//
// 配合 ListByPost 的「顶层 + 回复预览」策略：前端列表首屏拿预览，
// 「查看全部 xx 条回复」走本接口翻页。黑洞模式同 ListByPost：匿名 viewer 返回空。
//
// sort："asc"（最早优先，默认）/ "desc"（最新优先）。
func (s *Service) ListReplies(ctx context.Context, parentID, viewerUserID, sort string, page, limit int) ([]CommentDTO, int64, error) {
	// 黑洞模式：匿名 viewer 不查 DB（与 ListByPost 一致）
	if viewerUserID == "" {
		return []CommentDTO{}, 0, nil
	}
	pid, err := shared.ParseID(parentID)
	if err != nil {
		return nil, 0, err
	}
	viewerID, err := shared.ParseID(viewerUserID)
	if err != nil {
		return nil, 0, err
	}
	result, err := s.commentRepo.FindPage(ctx, domain.ListFilter{
		ParentID: &pid, Status: domain.StatusApproved, ViewerUserID: &viewerID, Sort: sort,
	}, shared.PageQuery{Page: page, Limit: limit}.Normalize())
	if err != nil {
		return nil, 0, err
	}
	items := result.Items
	dtos := make([]CommentDTO, 0, len(items))
	for _, c := range items {
		dtos = append(dtos, toDTO(c, nil, ""))
	}
	items, err = s.resolveReplyTargets(ctx, dtos, items, viewerUserID)
	if err != nil {
		return nil, 0, err
	}
	if err := s.enrichOAuthIdentities(ctx, dtos, items); err != nil {
		return nil, 0, err
	}
	if err := s.enrichEmotes(ctx, dtos); err != nil {
		return nil, 0, err
	}
	return dtos, result.Total, nil
}

// BatchUpdateStatus 批量更新评论状态，返回受影响行数
func (s *Service) BatchUpdateStatus(ctx context.Context, ids []string, status string) (int64, error) {
	if !domain.IsValidStatus(status) {
		return 0, domain.ErrInvalidStatus
	}
	if len(ids) == 0 {
		return 0, shared.BadRequest("评论 ID 列表不能为空")
	}
	domainIDs := make([]shared.ID, 0, len(ids))
	for _, idStr := range ids {
		id, err := shared.ParseID(idStr)
		if err != nil {
			return 0, err
		}
		domainIDs = append(domainIDs, id)
	}
	changed, err := s.commentRepo.BatchUpdateStatus(ctx, domainIDs, status)
	if err != nil {
		return 0, err
	}
	for _, id := range changed {
		switch status {
		case domain.StatusApproved:
			s.publish(ctx, domain.NewCommentApproved(id))
		case domain.StatusSpam:
			s.publish(ctx, domain.NewCommentSpammed(id))
		}
	}
	return int64(len(changed)), nil
}

// ListPending 列出待审核评论（后台，可选 anchor 维度筛选，Issue-0008）
func (s *Service) ListPending(ctx context.Context, anchorFilter domain.AnchorFilter, page, limit int) ([]CommentDTO, int64, error) {
	result, err := s.commentRepo.FindPage(ctx, domain.ListFilter{
		Status: domain.StatusPending, AnchorFilter: anchorFilter,
	}, shared.PageQuery{Page: page, Limit: limit}.Normalize())
	if err != nil {
		return nil, 0, err
	}
	items := result.Items
	// 建 parent_id → author_name 索引（同批里取，跨页 parent 取不到则留空）
	parentNames := buildParentNameMap(items)
	dtos := make([]CommentDTO, 0, len(items))
	for _, c := range items {
		name := ""
		if c.ParentID() != nil {
			name = parentNames[c.ParentID().String()]
		}
		dtos = append(dtos, toDTO(c, nil, name))
	}
	if err := s.enrichEmotes(ctx, dtos); err != nil {
		return nil, 0, err
	}
	return dtos, result.Total, nil
}

// CreateInput 创建评论入参（handler 层组装，application 层消费）。
type CreateInput struct {
	PostID   string // 所属文章 id
	ParentID string // 父评论 id（顶级评论为空）；非空时为嵌套回复

	// UserID 登录用户 id；空字符串表示匿名（双轨认证）。
	// 决定走哪条校验路径：非空 → 跳过验证码/配额；空 → 走匿名两步流校验。
	UserID string

	// 以下 author_* 字段：登录态由 handler 从 user 资料填充（请求体里的同名字段会被忽略防伪造）；
	// 匿名态由 handler 从请求体透传。匿名时 AuthorName/AuthorEmail 必填。
	AuthorName  string
	AuthorEmail string // 匿名必填；service 会再归一化一次保证与 CodeStore key 一致
	AuthorURL   string
	AvatarURL   string

	Body   string         // 评论正文（纯文本）
	Code   string         // 匿名必填：邮箱验证码。登录态忽略此字段。
	Anchor *domain.Anchor // 选区批注锚点；nil 表示自由评论。Anchor 非空时 UserID 必须非空。
	// Pictures 评论附图（Bilibili 式，可选）。handler 接线后流入 domain.SetPictures。
	Pictures []domain.Picture

	// IPHash 评论者 IP 的 SHA256（handler 用 middleware.GetClientIP + SHA256 算）。
	// 匿名评论的 per-post 配额依赖此字段；登录评论也填（反垃圾元数据统一）。
	IPHash    string
	UserAgent string
	// IsAI MCP/AI agent 发表标记。MCP create_* tool 恒 true；前台 HTTP 创建恒 false。
	IsAI bool
	// RequireParentAnchor 为 true 时，parent 必须是划线批注（有 anchor）；
	// MCP create_annotation 回复路径使用，避免对自由评论回复后 silently 变成自由回复。
	RequireParentAnchor bool
	// RejectAnchoredParent 为 true 时，parent 不得带锚点（须为底部自由评论）。
	// MCP create_comment 使用，避免回复批注时静默继承锚点进入批注流。
	RejectAnchoredParent bool
}

// Create 创建评论。
//
// 双轨认证（PRD-0001）：
//   - 登录（UserID 非空）：跳过验证码、跳过配额，author_* 由 handler 从 user 资料填
//   - 匿名（UserID 空）：CodeStore.Verify 校验验证码 → per-post 配额校验 → 落库
//
// ip_hash 一律由 handler 填充（登录/匿名都需要，配额与反垃圾元数据都用）。
func (s *Service) Create(ctx context.Context, in CreateInput) (CommentDTO, error) {
	// 站点评论总开关：关闭时拒绝（含匿名与批注入口，二者共用本用例）
	enabled, moderation := true, true
	if s.sitePolicy != nil {
		var err error
		enabled, moderation, err = s.sitePolicy.CommentPolicy(ctx)
		if err != nil {
			return CommentDTO{}, shared.Internal("读取评论设置失败", err)
		}
	}
	if !enabled {
		return CommentDTO{}, shared.Forbidden("评论已关闭")
	}

	postID, err := shared.ParseID(in.PostID)
	if err != nil {
		return CommentDTO{}, err
	}

	if in.IsAI {
		in.AuthorName = strings.TrimSpace(in.AuthorName)
		if in.AuthorName == "" {
			in.AuthorName = "未知模型"
		}
		if utf8.RuneCountInString(in.AuthorName) > 100 {
			return CommentDTO{}, shared.BadRequest("AI 署名不能超过 100 个字符")
		}
		in.AvatarURL = ""
	}
	isAnon := in.UserID == ""
	var userIDPtr *shared.ID
	actorExempt := false
	if !isAnon {
		uid, err := shared.ParseID(in.UserID)
		if err != nil {
			return CommentDTO{}, err
		}
		userIDPtr = &uid
		if validator, ok := s.emojiLookup.(appshared.CustomEmojiContentValidator); ok {
			if err := validator.ValidateContent(ctx, in.Body, *userIDPtr); err != nil {
				return CommentDTO{}, err
			}
		}
		// 真人登录态补齐作者快照，同时识别管理角色用于风控豁免；AI 自署名不读取持有人资料。
		if !in.IsAI && s.userRepo != nil && (in.AuthorName == "" || s.guard != nil) {
			u, err := s.userRepo.FindByID(ctx, *userIDPtr)
			if err != nil {
				return CommentDTO{}, err
			}
			actorExempt = u.Role().IsAdmin()
			if in.AuthorName == "" {
				in.AuthorName = u.Username().String()
				in.AuthorEmail = u.Email().String()
				if in.AvatarURL == "" {
					in.AvatarURL = u.AvatarURL()
				}
			}
		}
	}

	var article *post.Post
	if s.articleRepo != nil {
		var err error
		article, err = s.articleRepo.FindActiveByID(ctx, postID)
		if err != nil {
			return CommentDTO{}, err
		}
		if article == nil || !article.IsPublished() {
			return CommentDTO{}, post.ErrNotFound
		}
		if in.Anchor != nil && !article.AllowAnnotations() {
			return CommentDTO{}, shared.Forbidden("该文章已关闭批注")
		}
		if in.Anchor == nil && (in.ParentID == "" || isAnon) && !article.AllowComments() {
			return CommentDTO{}, shared.Forbidden("该文章已关闭评论")
		}
	}

	// 匿名路径：校验验证码 + 配额。
	if isAnon {
		if err := s.verifyAnonCode(ctx, in.AuthorEmail, in.Code); err != nil {
			return CommentDTO{}, err
		}
		if err := s.checkAnonQuota(ctx, postID, in.IPHash, in.AuthorEmail); err != nil {
			return CommentDTO{}, err
		}
	}
	if in.Anchor != nil {
		if article == nil {
			return CommentDTO{}, shared.Internal("未配置文章正文查找", nil)
		}
		if err := EnsureAnchorMatchesArticle(ResolveArticleHTML(article.ContentHTML(), article.ContentMD()), in.Anchor); err != nil {
			return CommentDTO{}, err
		}
	}

	modDecision, err := s.evaluateModeration(ctx, in, userIDPtr, actorExempt)
	if err != nil {
		return CommentDTO{}, err
	}
	if modDecision.Action == domainmod.ActionBlock {
		return CommentDTO{}, shared.BadRequest("评论内容包含不允许发布的信息，请修改后重试")
	}
	if modDecision.Action == domainmod.ActionMask && len(modDecision.Sanitized) > 0 {
		if sanitizedBody, ok := modDecision.Sanitized["body"]; ok {
			in.Body = sanitizedBody
		}
		if sanitizedName, ok := modDecision.Sanitized["author_name"]; ok {
			in.AuthorName = sanitizedName
		}
	}

	c, err := domain.NewComment(domain.CreateParams{
		ID:          shared.NewID(),
		PostID:      postID,
		UserID:      userIDPtr,
		Anchor:      in.Anchor,
		AuthorName:  in.AuthorName,
		AuthorEmail: in.AuthorEmail,
		AuthorURL:   in.AuthorURL,
		AvatarURL:   in.AvatarURL,
		Body:        in.Body,
		IsAI:        in.IsAI,
	})
	if err != nil {
		return CommentDTO{}, err
	}
	c.SetIPHash(in.IPHash)
	c.SetUserAgent(in.UserAgent)
	c.SetModerationHits(toCommentHits(modDecision.Hits))
	// pictures 接线（Issue-0003）：handler 传入则覆盖 NewComment 的空默认值。
	if len(in.Pictures) > 0 {
		c.SetPictures(in.Pictures)
	}

	// 设置父评论（回复）。同时记录被回复者昵称，给 toDTO 填 reply_to_name。
	var replyToName string
	related := []*domain.Comment{c}
	if in.ParentID != "" {
		parentID, err := shared.ParseID(in.ParentID)
		if err != nil {
			return CommentDTO{}, err
		}
		parent, err := s.commentRepo.FindByID(ctx, parentID)
		if err != nil {
			return CommentDTO{}, err
		}
		// 跨文章回复非法：parent 必须与当前评论同属一篇文章（对齐推文评论 CreateComment）
		if parent.PostID() != postID {
			return CommentDTO{}, shared.BadRequest("父评论不属于该文章")
		}
		if in.RequireParentAnchor && parent.Anchor() == nil {
			return CommentDTO{}, shared.BadRequest("回复批注要求父评论为划线批注（含选区锚点）")
		}
		if in.RejectAnchoredParent && parent.Anchor() != nil {
			return CommentDTO{}, shared.BadRequest("自由评论不能回复划线批注；请使用 create_annotation")
		}
		if article != nil {
			if parent.Anchor() != nil {
				if !article.AllowAnnotations() {
					return CommentDTO{}, shared.Forbidden("该文章已关闭批注")
				}
			} else if !article.AllowComments() {
				return CommentDTO{}, shared.Forbidden("该文章已关闭评论")
			}
		}
		if err := c.SetParent(parent); err != nil {
			return CommentDTO{}, err
		}
		if canReadReplyTarget(parent, in.UserID) {
			replyToName = parent.AuthorName()
			related = append(related, parent)
		}
		// 回复批注时，子评论自动继承父的 anchor。这样回复还在同一高亮区里，
		// 前端不用为回复单独锚定选区。仅当当前评论没传 anchor 时继承（避免覆盖显式传入）。
		if c.Anchor() == nil && parent.Anchor() != nil {
			c.SetInheritedAnchor(parent.Anchor())
		}
	} else {
		_ = c.SetParent(nil)
	}
	// 结合内容风控结论与站点审核策略决定最终初始状态：
	// spam → 直接归入垃圾箱；review → 强制待审；其余按免审核或信任阈值自动通过。
	switch modDecision.Action {
	case domainmod.ActionSpam:
		c.MarkSpam()
	case domainmod.ActionReview:
		// 保持 pending，由审核员在工作台复核
	default:
		if !moderation || modDecision.Trusted {
			c.Approve()
		}
	}
	if err := s.commentRepo.Save(ctx, c); err != nil {
		return CommentDTO{}, err
	}
	s.syncCommentRefs(ctx, c)
	switch c.Status() {
	case domain.StatusApproved:
		// 免审或信任放行直接公开：发 approved 事件（Auto=true，跳过评论者自我通知）
		s.publish(ctx, domain.NewCommentAutoApproved(c.ID()))
	case domain.StatusSpam:
		// 命中风控垃圾规则：发 spammed 事件进审计
		s.publish(ctx, domain.NewCommentSpammed(c.ID()))
	default:
		// 提交即 pending（人工审核制或命中待审规则），发事件供通知管理员待审
		s.publish(ctx, domain.NewCommentSubmitted(c.ID()))
	}
	dtos := []CommentDTO{toDTO(c, nil, replyToName)}
	if err := s.enrichOAuthIdentities(ctx, dtos, related); err != nil {
		return CommentDTO{}, err
	}
	dto := dtos[0]
	if err := s.enrichSingleEmote(ctx, &dto); err != nil {
		return CommentDTO{}, err
	}
	return dto, nil
}

// verifyAnonCode 校验匿名评论的邮箱验证码。
// email 会先归一化（与 domain.NewComment 的归一化一致），保证 key 一致。
func (s *Service) verifyAnonCode(ctx context.Context, email, code string) error {
	email = normalizeEmail(email)
	if email == "" || code == "" {
		return ErrInvalidCode
	}
	ok, err := s.codeStore.Verify(ctx, codePrefix, email, appshared.SHA256Hash(code))
	if err != nil {
		return shared.Internal("验证码校验失败", err)
	}
	if !ok {
		return ErrInvalidCode
	}
	return nil
}

// checkAnonQuota 校验「一篇一次」匿名配额。
func (s *Service) checkAnonQuota(ctx context.Context, postID shared.ID, ipHash, email string) error {
	email = normalizeEmail(email)
	n, err := s.commentRepo.CountByPostAndAnon(ctx, postID, ipHash, email)
	if err != nil {
		return err
	}
	if n >= 1 {
		return ErrAnonQuotaExceeded
	}
	return nil
}

// normalizeEmail 邮箱归一化（与 domain.normalizeEmail 一致：小写 + trim）。
// service 层在查 CodeStore / 配额前需用同一归一化 key。
func normalizeEmail(s string) string {
	return strings.ToLower(strings.TrimSpace(s))
}

// AnchorInput 锚点请求 DTO（handler 层接收的 JSON 形态，转成 domain.Anchor）。
//
// 字段语义与 domain.Anchor 一一对应，仅 JSON tag 不同（snake_case 外部契约 vs 驼峰内部）。
// 之所以独立一层 DTO：domain 层不感知 HTTP/JSON，转换逻辑集中在 application 层。
type AnchorInput struct {
	BlockID       string `json:"block_id"`        // 块标识符（块纯文本 SHA1 前 8 位）
	StartOffset   int    `json:"start_offset"`    // 选区起始偏移（块内字符位）
	EndOffset     int    `json:"end_offset"`      // 选区结束偏移（exclusive）
	SelectedText  string `json:"selected_text"`   // 选中原文（fuzzy 重定位锚）
	BlockHashSync string `json:"block_text_hash"` // 块内容快照（漂移检测）
}

// ToDomain 转成领域 Anchor。nil 接收者返回 nil（表示这是一条自由评论，非批注）。
func (a *AnchorInput) ToDomain() *domain.Anchor {
	if a == nil {
		return nil
	}
	return &domain.Anchor{
		BlockID:       a.BlockID,
		StartOffset:   a.StartOffset,
		EndOffset:     a.EndOffset,
		SelectedText:  a.SelectedText,
		BlockHashSync: a.BlockHashSync,
	}
}

// PictureInput 评论附图请求 DTO（handler 层接收的 JSON 形态，转成 domain.Picture）。
type PictureInput struct {
	URL    string `json:"url"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
	Size   int64  `json:"size"`
}

// ToDomain 切片转换：[]PictureInput → []domain.Picture。
func PicturesToDomain(in []PictureInput) []domain.Picture {
	if len(in) == 0 {
		return nil
	}
	out := make([]domain.Picture, len(in))
	for i, p := range in {
		out[i] = domain.Picture{URL: p.URL, Width: p.Width, Height: p.Height, Size: p.Size}
	}
	return out
}

// SendCodeInput 匿名评论第一步（发送验证码）的入参。
type SendCodeInput struct {
	PostID string // 所属文章 id（顺带校验格式，避免对不存在的文章发码）
	Email  string // 接收验证码的邮箱；service 内会归一化
}

// SendCode 匿名评论第一步：生成验证码 → 存 Redis → 发邮件。
//
// 编排参照 auth.RegisterUserHandler：发邮件失败仅 warn 不阻塞（devMode 下验证码打日志）。
func (s *Service) SendCode(ctx context.Context, in SendCodeInput) error {
	// 总开关同样拦截两步流第一步：评论已关闭时不发验证码邮件
	if s.sitePolicy != nil {
		enabled, _, err := s.sitePolicy.CommentPolicy(ctx)
		if err != nil {
			return shared.Internal("读取评论设置失败", err)
		}
		if !enabled {
			return shared.Forbidden("评论已关闭")
		}
	}
	email := normalizeEmail(in.Email)
	if email == "" {
		return shared.BadRequest("邮箱不能为空")
	}
	// 顺带校验 PostID 格式，避免对不存在或关闭评论的文章发码。
	postID, err := shared.ParseID(in.PostID)
	if err != nil {
		return err
	}
	if s.articleRepo != nil {
		article, err := s.articleRepo.FindActiveByID(ctx, postID)
		if err != nil {
			return err
		}
		if article == nil || !article.IsPublished() {
			return post.ErrNotFound
		}
		if !article.AllowComments() {
			return shared.Forbidden("该文章已关闭评论")
		}
	}
	code, err := appshared.GenerateVerificationCode()
	if err != nil {
		return shared.Internal("生成验证码失败", err)
	}
	if err := s.codeStore.Store(ctx, codePrefix, email, appshared.SHA256Hash(code)); err != nil {
		log.Error().Err(err).Msg("存储评论验证码失败")
	}
	if err := s.emailSender.SendVerificationCode(ctx, email, code); err != nil {
		log.Warn().Err(err).Str("email", email).Msg("发送评论验证邮件失败")
	}
	return nil
}

// AdminReplyInput 后台审核员直接回复评论的入参。
type AdminReplyInput struct {
	ParentID      string // 被回复评论 ID
	UserID        string // 当前登录审核员用户 ID（必填）
	AuthorName    string // 审核员昵称（为空时从 userRepo 读取）
	AuthorEmail   string // 审核员邮箱
	AvatarURL     string // 审核员头像
	Body          string // 回复正文（纯文本）
	ApproveParent bool   // 为 true 时同步将非 approved 的父评论审核通过
	IPHash        string
	UserAgent     string
}

// AdminReplyResult 后台管理员回复结果。
type AdminReplyResult struct {
	// Reply 新建的回复评论（已自动置为 approved）
	Reply CommentDTO `json:"reply"`
	// ParentApproved 本次操作是否将父评论状态更新为了 approved
	ParentApproved bool `json:"parent_approved"`
}

// AdminReply 后台工作台直接回复评论，可选在同一事务中将父评论审核通过。
//
// 与前台 Create 的区别：
//   - 始终以当前登录管理员账号署名（不硬编码“站长”），且回复直接置为 approved
//   - 绕过站点审核开关与前台评论关闭拦截，允许审核员处理存量/待审留言
//   - 回复批注时自动继承父评论锚点，确保前台文章页在同一批注线程内展示
func (s *Service) AdminReply(ctx context.Context, in AdminReplyInput) (AdminReplyResult, error) {
	if in.UserID == "" {
		return AdminReplyResult{}, shared.Unauthorized("请先登录")
	}
	uid, err := shared.ParseID(in.UserID)
	if err != nil {
		return AdminReplyResult{}, err
	}
	parentID, err := shared.ParseID(in.ParentID)
	if err != nil {
		return AdminReplyResult{}, err
	}
	parent, err := s.commentRepo.FindByID(ctx, parentID)
	if err != nil {
		return AdminReplyResult{}, err
	}
	if parent.Status() == domain.StatusDeleted {
		return AdminReplyResult{}, shared.BadRequest("已删除的评论无法回复")
	}

	body := strings.TrimSpace(in.Body)
	if validator, ok := s.emojiLookup.(appshared.CustomEmojiContentValidator); ok {
		if err := validator.ValidateContent(ctx, body, uid); err != nil {
			return AdminReplyResult{}, err
		}
	}
	if in.AuthorName == "" && s.userRepo != nil {
		u, err := s.userRepo.FindByID(ctx, uid)
		if err != nil {
			return AdminReplyResult{}, err
		}
		in.AuthorName = u.Username().String()
		in.AuthorEmail = u.Email().String()
		if in.AvatarURL == "" {
			in.AvatarURL = u.AvatarURL()
		}
	}

	reply, err := domain.NewComment(domain.CreateParams{
		ID:          shared.NewID(),
		PostID:      parent.PostID(),
		UserID:      &uid,
		AuthorName:  in.AuthorName,
		AuthorEmail: in.AuthorEmail,
		AvatarURL:   in.AvatarURL,
		Body:        body,
	})
	if err != nil {
		return AdminReplyResult{}, err
	}
	reply.SetIPHash(in.IPHash)
	reply.SetUserAgent(in.UserAgent)
	if err := reply.SetParent(parent); err != nil {
		return AdminReplyResult{}, err
	}
	if parent.Anchor() != nil {
		reply.SetInheritedAnchor(parent.Anchor())
	}
	reply.Approve()

	needApproveParent := in.ApproveParent && !parent.IsApproved()
	if needApproveParent {
		if err := s.commentRepo.SaveReplyAndApproveParent(ctx, reply, parent.ID()); err != nil {
			return AdminReplyResult{}, err
		}
		s.publish(ctx, domain.NewCommentApproved(parent.ID()))
		s.publish(ctx, domain.NewCommentAutoApproved(reply.ID()))
	} else {
		if err := s.commentRepo.Save(ctx, reply); err != nil {
			return AdminReplyResult{}, err
		}
		s.publish(ctx, domain.NewCommentAutoApproved(reply.ID()))
	}

	dtos := []CommentDTO{toDTO(reply, nil, parent.AuthorName())}
	if err := s.enrichOAuthIdentities(ctx, dtos, []*domain.Comment{reply, parent}); err != nil {
		return AdminReplyResult{}, err
	}
	dto := dtos[0]
	if err := s.enrichSingleEmote(ctx, &dto); err != nil {
		return AdminReplyResult{}, err
	}
	return AdminReplyResult{Reply: dto, ParentApproved: needApproveParent}, nil
}

// Approve 审核通过
func (s *Service) Approve(ctx context.Context, id string) error {
	cid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	if err := s.commentRepo.UpdateStatus(ctx, cid, domain.StatusApproved); err != nil {
		return err
	}
	// 审核操作不经聚合根（repo 直改状态），手动构造事件发布
	s.publish(ctx, domain.NewCommentApproved(cid))
	return nil
}

// MarkSpam 标记垃圾
func (s *Service) MarkSpam(ctx context.Context, id string) error {
	cid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	if err := s.commentRepo.UpdateStatus(ctx, cid, domain.StatusSpam); err != nil {
		return err
	}
	s.publish(ctx, domain.NewCommentSpammed(cid))
	return nil
}

// Delete 删除评论
func (s *Service) Delete(ctx context.Context, id string) error {
	cid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	if err := s.commentRepo.Delete(ctx, cid); err != nil {
		return err
	}
	if s.mediaRefs != nil {
		_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerComment, cid.String(), "评论删除")
	}
	s.publish(ctx, domain.NewCommentDeleted(cid))
	return nil
}

// publish 发布单个领域事件（审计订阅者消费）
func (s *Service) publish(ctx context.Context, event shared.DomainEvent) {
	if err := s.bus.Publish(ctx, []shared.DomainEvent{event}); err != nil {
		log.Warn().Err(err).Msg("发布评论事件失败")
	}
}

// toDTO 把 domain.Comment 转成 CommentDTO。
//
// postAuthorID 非空时用于计算 IsAuthor（comment.created_by == post.author_id）；
// nil 时 IsAuthor 恒为 false（适用于后台管理等不需要作者高亮的场景）。
//
// replyToName 是被回复者的昵称。回复节点才传（顶层评论传空串）。
// 调用方负责从 parent 评论解析名字——批量场景用 buildParentNameMap 一次性建索引，
// 单条场景（如 Create 返回）直接从已查到的 parent 取。避免 toDTO 内部反查 parent 造成 N+1。
func toDTO(c *domain.Comment, postAuthorID *shared.ID, replyToName string) CommentDTO {
	dto := CommentDTO{
		ID: c.ID().String(), PostID: c.PostID().String(),
		ReplyToName: replyToName,
		Depth:       c.Depth(), AuthorName: c.AuthorName(),
		AvatarURL: c.AvatarURL(), Body: c.Body(),
		Pictures: c.Pictures(), Status: c.Status(), IsAI: c.IsAI(),
		CreatedAt: c.CreatedAt().Format(time.RFC3339),
	}
	if c.ParentID() != nil {
		dto.ParentID = c.ParentID().String()
		dto.ThreadRootID, _, _ = strings.Cut(c.Path(), "/")
	}
	// is_author：仅当提供了 postAuthorID 且评论者登录态（created_by 非空）且二者相等时为 true
	// AI 评论即便由作者 PAT 发表也不算作者本人（无皇冠/高亮）。
	if !c.IsAI() && postAuthorID != nil && c.UserID() != nil && *c.UserID() == *postAuthorID {
		dto.IsAuthor = true
	}
	// anchor：批注才有，转成 DTO 形态（snake_case）
	if a := c.Anchor(); a != nil {
		dto.Anchor = &AnchorDTO{
			BlockID:       a.BlockID,
			StartOffset:   a.StartOffset,
			EndOffset:     a.EndOffset,
			SelectedText:  a.SelectedText,
			BlockHashSync: a.BlockHashSync,
		}
	}
	return dto
}

// buildParentNameMap 从已加载的评论建立作者昵称索引。
func buildParentNameMap(items []*domain.Comment) map[string]string {
	m := make(map[string]string, len(items))
	for _, c := range items {
		m[c.ID().String()] = c.AuthorName()
	}
	return m
}

func (s *Service) resolveReplyTargets(ctx context.Context, dtos []CommentDTO, comments []*domain.Comment, viewerUserID string) ([]*domain.Comment, error) {
	names := buildParentNameMap(comments)
	missing := make([]shared.ID, 0)
	seen := make(map[shared.ID]struct{})
	for _, c := range comments {
		parentID := c.ParentID()
		if parentID == nil {
			continue
		}
		if _, ok := names[parentID.String()]; ok {
			continue
		}
		if _, ok := seen[*parentID]; ok {
			continue
		}
		seen[*parentID] = struct{}{}
		missing = append(missing, *parentID)
	}
	if len(missing) > 0 {
		parents, err := s.commentRepo.FindByIDs(ctx, missing)
		if err != nil {
			return nil, err
		}
		for _, parent := range parents {
			if canReadReplyTarget(parent, viewerUserID) {
				names[parent.ID().String()] = parent.AuthorName()
				comments = append(comments, parent)
			}
		}
	}
	for i := range dtos {
		dtos[i].ReplyToName = names[dtos[i].ParentID]
		for j := range dtos[i].Replies {
			reply := &dtos[i].Replies[j]
			reply.ReplyToName = names[reply.ParentID]
		}
	}
	return comments, nil
}

func canReadReplyTarget(c *domain.Comment, viewerUserID string) bool {
	return c.IsApproved() || (c.Status() == domain.StatusPending && c.UserID() != nil && c.UserID().String() == viewerUserID)
}

// emojiBodyPattern 匹配 body 中的 [name] 表情占位符（含方括号）。
var emojiBodyPattern = regexp.MustCompile(`\[([^\]]+)\]`)

// collectEmojiNames 将 body 中所有 [name] 占位符加入 set（key 含方括号，如 "[doge]"）。
func collectEmojiNames(body string, set map[string]bool) {
	for _, m := range emojiBodyPattern.FindAllString(body, -1) {
		set[m] = true
	}
}

// filterEmoteForBody 从全量 emote 表中筛出 body 实际用到的表情。
func filterEmoteForBody(body string, all map[string]EmojiRef) map[string]EmojiRef {
	result := make(map[string]EmojiRef)
	for _, m := range emojiBodyPattern.FindAllString(body, -1) {
		if ref, ok := all[m]; ok {
			result[m] = ref
		}
	}
	if len(result) == 0 {
		return nil
	}
	return result
}

// enrichEmotes 批量填充 DTO 切片的 Emote 字段。
// 从所有 body（含嵌套 Replies）中提取唯一 [name]，一次批量查表，逐个填充。
func (s *Service) enrichEmotes(ctx context.Context, dtos []CommentDTO) error {
	if s.emojiLookup == nil || len(dtos) == 0 {
		return nil
	}
	nameSet := make(map[string]bool)
	for i := range dtos {
		collectEmojiNames(dtos[i].Body, nameSet)
		for j := range dtos[i].Replies {
			collectEmojiNames(dtos[i].Replies[j].Body, nameSet)
		}
	}
	if len(nameSet) == 0 {
		return nil
	}
	names := make([]string, 0, len(nameSet))
	for n := range nameSet {
		names = append(names, n)
	}
	emoteMap, err := s.emojiLookup.FindByNames(ctx, names)
	if err != nil {
		return err
	}
	for i := range dtos {
		dtos[i].Emote = filterEmoteForBody(dtos[i].Body, emoteMap)
		for j := range dtos[i].Replies {
			dtos[i].Replies[j].Emote = filterEmoteForBody(dtos[i].Replies[j].Body, emoteMap)
		}
	}
	return nil
}

// authorIdent 评论作者的展示身份：第三方登录角标（User.OAuthIdentity）与站内用户名。
type authorIdent struct{ provider, profileURL, username string }

// enrichOAuthIdentities 批量填充作者展示信息：OAuth 角标、站内用户名与注销占位。
//
// 按 comments 的 user_id 去重后一次 FindByIDsForDisplay 查 users（含已注销，
// 与登录路径的排除查询分野），再按 commentID 回填（含嵌套 Replies）：
//   - 活跃作者：填 AuthorProvider/AuthorProfileURL（角标）与 AuthorUsername，快照名照常
//   - 已注销作者：覆盖快照为「已注销用户」占位（名字占位、头像清空、无角标），
//     其被回复引用（reply_to_name）同样替换
//
// 匿名评论（user_id 空）不填。userRepo 未注入（测试）时跳过。
func (s *Service) enrichOAuthIdentities(ctx context.Context, dtos []CommentDTO, comments []*domain.Comment) error {
	if s.userRepo == nil || len(dtos) == 0 || len(comments) == 0 {
		return nil
	}
	userIDSet := make(map[shared.ID]struct{}, len(comments))
	for _, c := range comments {
		if c.UserID() != nil {
			userIDSet[*c.UserID()] = struct{}{}
		}
	}
	if len(userIDSet) == 0 {
		return nil
	}
	userIDs := make([]shared.ID, 0, len(userIDSet))
	for id := range userIDSet {
		userIDs = append(userIDs, id)
	}
	users, err := s.userRepo.FindByIDsForDisplay(ctx, userIDs)
	if err != nil {
		return err
	}
	identByUser := make(map[string]authorIdent, len(users))
	deletedByUser := make(map[string]bool, len(users))
	for _, u := range users {
		if u.IsDeleted() {
			deletedByUser[u.GetID().String()] = true
			continue // 已注销不填角标，走占位
		}
		provider, profileURL := u.OAuthIdentity()
		identByUser[u.GetID().String()] = authorIdent{
			provider: provider, profileURL: profileURL, username: u.Username().String(),
		}
	}

	// commentID → 作者/父评论作者是否已注销
	authorDeleted := make(map[string]bool, len(comments))
	parentAuthorDeleted := make(map[string]bool, len(comments))
	authorIDByComment := make(map[string]string, len(comments))
	aiComment := make(map[string]bool, len(comments))
	for _, c := range comments {
		if c.IsAI() {
			aiComment[c.ID().String()] = true
		}
		if c.UserID() != nil {
			authorIDByComment[c.ID().String()] = c.UserID().String()
		}
	}
	for _, c := range comments {
		if uid, ok := authorIDByComment[c.ID().String()]; ok && deletedByUser[uid] {
			authorDeleted[c.ID().String()] = true
		}
		if c.ParentID() != nil {
			// AI 被回复者保留署名，不随 PAT 持有人注销改名。
			if puid, ok := authorIDByComment[c.ParentID().String()]; ok && deletedByUser[puid] && !aiComment[c.ParentID().String()] {
				parentAuthorDeleted[c.ID().String()] = true
			}
		}
	}
	identByComment := make(map[string]authorIdent, len(comments))
	for _, c := range comments {
		if c.UserID() == nil {
			continue
		}
		if ident, ok := identByUser[c.UserID().String()]; ok {
			identByComment[c.ID().String()] = ident
		}
	}
	fill := func(d *CommentDTO) {
		if d.IsAI {
			// AI 评论保留自署名快照，即使 PAT 持有人已软删也不改名，
			// 且不挂 GitHub/Google 角标与站内主页链接，避免看起来像真人留言。
			d.AuthorProvider = ""
			d.AuthorProfileURL = ""
			d.AuthorUsername = ""
		} else if authorDeleted[d.ID] {
			d.AuthorName = DeletedUserName
			d.AvatarURL = ""
			d.AuthorProvider = ""
			d.AuthorProfileURL = ""
			d.AuthorUsername = ""
		} else if ident, ok := identByComment[d.ID]; ok {
			d.AuthorProvider = ident.provider
			d.AuthorProfileURL = ident.profileURL
			d.AuthorUsername = ident.username
		}
		if parentAuthorDeleted[d.ID] {
			d.ReplyToName = DeletedUserName
		}
	}
	for i := range dtos {
		fill(&dtos[i])
		for j := range dtos[i].Replies {
			fill(&dtos[i].Replies[j])
		}
	}
	return nil
}

// enrichSingleEmote 填充单条 DTO 的 Emote 字段。
func (s *Service) enrichSingleEmote(ctx context.Context, dto *CommentDTO) error {
	if s.emojiLookup == nil {
		return nil
	}
	nameSet := make(map[string]bool)
	collectEmojiNames(dto.Body, nameSet)
	for _, reply := range dto.Replies {
		collectEmojiNames(reply.Body, nameSet)
	}
	if len(nameSet) == 0 {
		return nil
	}
	names := make([]string, 0, len(nameSet))
	for n := range nameSet {
		names = append(names, n)
	}
	emoteMap, err := s.emojiLookup.FindByNames(ctx, names)
	if err != nil {
		return err
	}
	dto.Emote = filterEmoteForBody(dto.Body, emoteMap)
	return nil
}

// enrichAdminEmotes 批量填充后台管理 DTO 的 Emote 字段。
func (s *Service) enrichAdminEmotes(ctx context.Context, dtos []AdminCommentDTO) error {
	if s.emojiLookup == nil || len(dtos) == 0 {
		return nil
	}
	nameSet := make(map[string]bool)
	for i := range dtos {
		collectEmojiNames(dtos[i].Body, nameSet)
	}
	if len(nameSet) == 0 {
		return nil
	}
	names := make([]string, 0, len(nameSet))
	for n := range nameSet {
		names = append(names, n)
	}
	emoteMap, err := s.emojiLookup.FindByNames(ctx, names)
	if err != nil {
		return err
	}
	for i := range dtos {
		dtos[i].Emote = filterEmoteForBody(dtos[i].Body, emoteMap)
	}
	return nil
}

// resolveAdminReplyTargets 跨页补齐后台评论的被回复目标昵称与正文（后台无黑洞限制）。
func (s *Service) resolveAdminReplyTargets(ctx context.Context, dtos []AdminCommentDTO, comments []*domain.Comment) ([]*domain.Comment, error) {
	byID := make(map[string]*domain.Comment, len(comments))
	for _, c := range comments {
		byID[c.ID().String()] = c
	}
	missing := make([]shared.ID, 0)
	seen := make(map[shared.ID]struct{})
	for _, c := range comments {
		parentID := c.ParentID()
		if parentID == nil {
			continue
		}
		if _, ok := byID[parentID.String()]; ok {
			continue
		}
		if _, ok := seen[*parentID]; ok {
			continue
		}
		seen[*parentID] = struct{}{}
		missing = append(missing, *parentID)
	}
	if len(missing) > 0 {
		parents, err := s.commentRepo.FindByIDs(ctx, missing)
		if err != nil {
			return nil, err
		}
		for _, parent := range parents {
			byID[parent.ID().String()] = parent
			comments = append(comments, parent)
		}
	}
	for i := range dtos {
		if dtos[i].ParentID == "" {
			continue
		}
		if parent, ok := byID[dtos[i].ParentID]; ok {
			dtos[i].ReplyToName = parent.AuthorName()
			dtos[i].ParentBody = parent.Body()
		}
	}
	return comments, nil
}

// enrichAdminIdentities 复用 enrichOAuthIdentities 为后台 DTO 填充真实登录渠道与注销占位。
func (s *Service) enrichAdminIdentities(ctx context.Context, dtos []AdminCommentDTO, comments []*domain.Comment) error {
	if s.userRepo == nil || len(dtos) == 0 || len(comments) == 0 {
		return nil
	}
	base := make([]CommentDTO, len(dtos))
	for i := range dtos {
		base[i] = dtos[i].CommentDTO
	}
	if err := s.enrichOAuthIdentities(ctx, base, comments); err != nil {
		return err
	}
	for i := range dtos {
		dtos[i].CommentDTO = base[i]
	}
	return nil
}

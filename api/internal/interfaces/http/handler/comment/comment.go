// Package comment 提供 comment 模块的 HTTP handler。
package comment

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/go-playground/validator/v10"

	appcomment "violet-api/internal/application/comment"
	domaincomment "violet-api/internal/domain/comment"
	domainmod "violet-api/internal/domain/moderation"
	domainpost "violet-api/internal/domain/post"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
	interfacesmw "violet-api/internal/interfaces/http/middleware"
	"violet-api/internal/interfaces/http/response"
	"violet-api/internal/middleware"
)

// commentService handler 层依赖的 application service 接口视图。
//
// 之所以独立定义而非直接用 *appcomment.Service 具体类型：让 handler 测试可以注入
// stub 实现（见 comment_test.go 的 stubCommentService），避免在测试里启动完整 service +
// 真实 repo/codeStore。*appcomment.Service 通过 Go 结构化接口天然满足此契约。
type commentService interface {
	ListByPost(ctx context.Context, postID, viewerUserID, postAuthorID string, anchorFilter domaincomment.AnchorFilter, depthFilter domaincomment.DepthFilter, blockID, sort string, page, limit int) ([]appcomment.CommentDTO, int64, error)
	ListReplies(ctx context.Context, parentID, viewerUserID, sort string, page, limit int) ([]appcomment.CommentDTO, int64, error)
	Create(ctx context.Context, in appcomment.CreateInput) (appcomment.CommentDTO, error)
	SendCode(ctx context.Context, in appcomment.SendCodeInput) error
	ListPending(ctx context.Context, anchorFilter domaincomment.AnchorFilter, page, limit int) ([]appcomment.CommentDTO, int64, error)
	ListAll(ctx context.Context, status string, anchorFilter domaincomment.AnchorFilter, page, limit int) ([]appcomment.AdminCommentDTO, int64, error)
	ListLatest(ctx context.Context, limit int) ([]appcomment.AdminCommentDTO, error)
	CountPending(ctx context.Context) (int64, error)
	CountByStatus(ctx context.Context, anchorFilter domaincomment.AnchorFilter) (domaincomment.StatusCounts, error)
	GetDetail(ctx context.Context, id string) (appcomment.AdminCommentDTO, error)
	BatchUpdateStatus(ctx context.Context, ids []string, status string) (int64, error)
	AdminReply(ctx context.Context, in appcomment.AdminReplyInput) (appcomment.AdminReplyResult, error)
	BlacklistAuthor(ctx context.Context, commentID string, kind domainmod.BlacklistKind, reason string) (domainmod.BlacklistEntry, error)
	Approve(ctx context.Context, id string) error
	MarkSpam(ctx context.Context, id string) error
	Delete(ctx context.Context, id string) error
	AnnotationSummary(ctx context.Context, postID, viewerUserID, postAuthorID string) ([]appcomment.BlockCountDTO, error)
}

// Handler 评论 HTTP 处理器。
type Handler struct {
	svc      commentService            // application 层用例服务
	users    domainuser.UserRepository // 取登录评论者的资料（username/avatar）填充 author_*；匿名评论不查
	posts    domainpost.PostRepository // 取文章 author_id 用于计算 CommentDTO.is_author（作者高亮）
	validate *validator.Validate       // 请求体字段校验（go-playground/validator）
}

// NewHandler 创建评论 handler。
//
// users/posts 可为 nil（仅当确信不需要登录评论资料/作者高亮时；正常流程应注入）。
func NewHandler(svc *appcomment.Service, users domainuser.UserRepository, posts domainpost.PostRepository) *Handler {
	return &Handler{svc: svc, users: users, posts: posts, validate: validator.New()}
}

// ListByPost 按文章列出评论（前台公开）。
//
// 黑洞模式：匿名 viewer（无会话）→ service 返回空数组；
// 登录 viewer → service 返回 approved ∪ 自己 pending。
//
// type query param 控制按 anchor 维度过滤（默认 free）：
//   - "" 或 "free"：仅自由评论（前端底部评论区期望）
//   - "annotation"：仅批注（前端批注角标层期望）
//   - "all"：全部（后台/调试）
//
// 把自由评论与批注拆成两条独立查询，避免批注混进底部评论列表。
func (h *Handler) ListByPost(w http.ResponseWriter, r *http.Request) {
	postID := r.PathValue("postId")
	viewerID := interfacesmw.GetUserIDFromContext(r)
	page, limit := response.ParsePaging(r)
	sort, err := shared.ParseCommentSort(r.URL.Query().Get("sort"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}

	// 解析 type → AnchorFilter；空串/未知值降级为 free（保守默认，避免误返批注到评论区）。
	anchorFilter := mapCommentType(r.URL.Query().Get("type"))

	authorID := h.postAuthorID(r.Context(), postID)

	// top_level query param：true 时只返回顶层评论（depth=0），配合「按需拉回复」分页策略。
	// 默认 false（兼容老调用方，返回顶层+回复全部）。
	depthFilter := domaincomment.DepthFilterAll
	if r.URL.Query().Get("top_level") == "true" {
		depthFilter = domaincomment.DepthFilterTopLevel
	}

	blockID := r.URL.Query().Get("block_id")

	items, total, err := h.svc.ListByPost(r.Context(), postID, viewerID, authorID, anchorFilter, depthFilter, blockID, sort, page, limit)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, items, page, limit, total)
}

// postAuthorID 查文章作者 ID，用于 service 计算 is_author（作者高亮）。
// 查询失败时返回空串，is_author 恒为 false，不阻塞响应。
func (h *Handler) postAuthorID(ctx context.Context, postID string) string {
	if h.posts == nil {
		return ""
	}
	pid, err := shared.ParseID(postID)
	if err != nil {
		return ""
	}
	p, err := h.posts.FindByID(ctx, pid)
	if err != nil {
		return ""
	}
	return p.AuthorID().String()
}

// AnnotationSummary 按块聚合统计批注数量（轻量端点，不含正文/回复）。
// 黑洞模式：匿名 viewer 返回空数组。
func (h *Handler) AnnotationSummary(w http.ResponseWriter, r *http.Request) {
	postID := r.PathValue("postId")
	viewerID := interfacesmw.GetUserIDFromContext(r)
	blocks, err := h.svc.AnnotationSummary(r.Context(), postID, viewerID, h.postAuthorID(r.Context(), postID))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, blocks)
}

// ListReplies 列出某顶层评论下的扁平回复（GET /comments/{commentId}/replies）。
//
// sort query param 控制排序："asc"（默认，最早优先）/ "desc"（最新优先）。
// 黑洞模式：匿名 viewer → service 返回空数组。与 ListByPost 同语义。
func (h *Handler) ListReplies(w http.ResponseWriter, r *http.Request) {
	commentID := r.PathValue("commentId")
	viewerID := interfacesmw.GetUserIDFromContext(r)
	page, limit := response.ParsePaging(r)
	sort := r.URL.Query().Get("sort")
	if sort == "" {
		sort = "asc"
	}
	items, total, err := h.svc.ListReplies(r.Context(), commentID, viewerID, sort, page, limit)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, items, page, limit, total)
}

// ListLatest 全站最新已审核评论（公开橱窗，首页「尺素」区块消费）。
//
// 过滤口径（approved + 自由评论 + 顶层）与 limit 钳制在 service 层；
// limit 缺省/非法时传 0，由 service 回落默认值。
func (h *Handler) ListLatest(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := h.svc.ListLatest(r.Context(), limit)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, items)
}

// mapCommentType 把 ?type= query param 映射为 domain.AnchorFilter。
//
// 空串/未知值降级为 AnchorFilterFree（保守默认：避免老调用方误把批注带进评论区）。
func mapCommentType(t string) domaincomment.AnchorFilter {
	switch t {
	case "annotation":
		return domaincomment.AnchorFilterAnnotation
	case "all":
		return domaincomment.AnchorFilterAll
	case "free":
		return domaincomment.AnchorFilterFree
	default:
		return domaincomment.AnchorFilterFree
	}
}

// ListPending 列出待审核评论（后台）。
//
// ?type= query param 控制按 anchor 维度过滤（默认 all，与前台 ListByPost 默认 free 区分——
// 后台管理要看全部）：free/annotation/all。让管理员审核时区分批注与自由评论（Issue-0008）。
func (h *Handler) ListPending(w http.ResponseWriter, r *http.Request) {
	page, limit := response.ParsePaging(r)
	anchorFilter := mapAdminCommentType(r.URL.Query().Get("type"))
	items, total, err := h.svc.ListPending(r.Context(), anchorFilter, page, limit)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, items, page, limit, total)
}

// ListAll 全局评论列表（后台管理，支持状态 + anchor 维度筛选）。
//
// status query param 控制状态筛选；type query param 控制 anchor 维度筛选（默认 all）。
// 两个维度正交，让管理员审核时区分批注与自由评论（Issue-0008）。
func (h *Handler) ListAll(w http.ResponseWriter, r *http.Request) {
	page, limit := response.ParsePaging(r)
	status := r.URL.Query().Get("status")
	anchorFilter := mapAdminCommentType(r.URL.Query().Get("type"))
	items, total, err := h.svc.ListAll(r.Context(), status, anchorFilter, page, limit)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondPaged(w, items, page, limit, total)
}

// mapAdminCommentType 把后台评论列表的 ?type= query param 映射为 domain.AnchorFilter。
//
// 与前台 mapCommentType 的关键差别：空串/未知值降级为 AnchorFilterAll（后台要看全部），
// 而前台降级为 AnchorFilterFree（保守默认，避免误返批注到评论区）。
func mapAdminCommentType(t string) domaincomment.AnchorFilter {
	switch t {
	case "annotation":
		return domaincomment.AnchorFilterAnnotation
	case "all":
		return domaincomment.AnchorFilterAll
	case "free":
		return domaincomment.AnchorFilterFree
	default:
		return domaincomment.AnchorFilterAll
	}
}

// CountPending 统计待审核评论数量（后台角标）
func (h *Handler) CountPending(w http.ResponseWriter, r *http.Request) {
	count, err := h.svc.CountPending(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, map[string]any{"count": count})
}

// CountByStatus 按审核状态汇总评论数量（后台审核工作台标签计数，支持 ?type=all|free|annotation）
func (h *Handler) CountByStatus(w http.ResponseWriter, r *http.Request) {
	anchorFilter := mapAdminCommentType(r.URL.Query().Get("type"))
	counts, err := h.svc.CountByStatus(r.Context(), anchorFilter)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, counts)
}

// GetDetail 获取评论详情（后台管理，含所属文章）
func (h *Handler) GetDetail(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	dto, err := h.svc.GetDetail(r.Context(), id)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

type batchUpdateStatusRequest struct {
	IDs    []string `json:"ids" validate:"required,min=1,max=100"`
	Status string   `json:"status" validate:"required,oneof=pending approved spam deleted"`
}

// BatchUpdateStatus 批量更新评论状态
func (h *Handler) BatchUpdateStatus(w http.ResponseWriter, r *http.Request) {
	var req batchUpdateStatusRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	affected, err := h.svc.BatchUpdateStatus(r.Context(), req.IDs, req.Status)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, map[string]any{"affected": affected})
}

// createCommentRequest 创建评论的请求体（双轨认证：登录/匿名字段混在同一结构）。
//
// 字段消费规则（见 Handler.Create）：
//   - 登录态：忽略 AuthorName/AuthorEmail/AuthorURL/AvatarURL，从 user 资料填充；忽略 Code
//   - 匿名态：AuthorName/AuthorEmail 必填，Code 必填（邮箱验证码）
//   - Anchor 非空时强制登录（匿名带 anchor → 401）
type createCommentRequest struct {
	Body     string `json:"body" validate:"required"` // 评论正文（纯文本）
	ParentID string `json:"parent_id"`                // 父评论 id；非空表示嵌套回复

	// 以下四项仅匿名评论消费；登录态由 handler 从 user 资料覆盖（防伪造）。
	AuthorName  string `json:"author_name"  validate:"omitempty"`       // 匿名必填（handler 层校验，非 validator）
	AuthorEmail string `json:"author_email" validate:"omitempty,email"` // 匿名必填；email 格式校验
	AuthorURL   string `json:"author_url"`                              // 可选个人站点
	AvatarURL   string `json:"avatar_url"`                              // 可选头像 URL

	Code     string                    `json:"code"`     // 匿名必填：邮箱验证码（来自 /comments/code）
	Anchor   *appcomment.AnchorInput   `json:"anchor"`   // 选区批注锚点；非空强制登录
	Pictures []appcomment.PictureInput `json:"pictures"` // 评论附图（可选，Bilibili 式）
}

// Create 创建评论（前台公开，双轨认证）。
//
// 双轨认证（PRD-0001）：
//   - 登录（会话有 userID）：跳过验证码/配额，author_* 从 user 资料填充
//   - 匿名：必须 author_name + author_email + 邮箱验证码 code；走一篇一次配额
//   - 带 anchor（选区批注）：强制登录，否则 401；锚点按当前已发布正文与可批注块
//     种类在 service 层验收，不匹配返回 400/404
//
// ip_hash 一律由 handler 从 middleware.GetClientIP + SHA256 计算填充。
func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	postID := r.PathValue("postId")
	var req createCommentRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}

	userID := interfacesmw.GetUserIDFromContext(r)
	ipHash := hashIP(middleware.GetClientIP(r))

	in := appcomment.CreateInput{
		PostID: postID, ParentID: req.ParentID,
		Body: req.Body, Code: req.Code,
		Anchor:   req.Anchor.ToDomain(),
		Pictures: appcomment.PicturesToDomain(req.Pictures),
		IPHash:   ipHash, UserAgent: r.UserAgent(),
	}

	if userID != "" {
		// 登录路径：从 user 资料填 author_*，忽略请求体里的对应字段（防伪造）。
		uid, err := shared.ParseID(userID)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		if h.users != nil {
			u, err := h.users.FindByID(r.Context(), uid)
			if err != nil {
				response.RespondError(w, r, err)
				return
			}
			in.AuthorName = u.Username().String()
			in.AuthorEmail = u.Email().String()
			in.AvatarURL = u.AvatarURL()
		}
		in.UserID = userID
	} else {
		// 匿名路径：必须手填 author_name + author_email。
		if req.AuthorName == "" || req.AuthorEmail == "" {
			response.RespondError(w, r, shared.BadRequest("昵称和邮箱不能为空"))
			return
		}
		in.AuthorName = req.AuthorName
		in.AuthorEmail = req.AuthorEmail
		in.AuthorURL = req.AuthorURL
		in.AvatarURL = req.AvatarURL
	}

	// 批注强制登录：anchor 非空 + 匿名 → 401。
	// （domain.NewComment 也会做这层校验，但提前在 handler 返回更精确的 HTTP 语义。）
	if in.Anchor != nil && userID == "" {
		response.RespondError(w, r, shared.Unauthorized("划线批注需要登录"))
		return
	}
	// 回复要登录。和批注强制登录一个道理，不然匿名能借回复绕过配额刷屏。
	if in.ParentID != "" && userID == "" {
		response.RespondError(w, r, shared.Unauthorized("回复评论需要登录"))
		return
	}

	dto, err := h.svc.Create(r.Context(), in)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

// sendCodeRequest 匿名评论发码请求体（仅 email 一项）。
type sendCodeRequest struct {
	Email string `json:"email" validate:"required,email"` // 接收验证码的邮箱
}

// SendCode 匿名评论第一步：发送邮箱验证码（前台公开）。
//
// 仅匿名评论需要；登录用户不调用此端点。挂独立限流 CommentCodeRateLimit 防邮件轰炸。
func (h *Handler) SendCode(w http.ResponseWriter, r *http.Request) {
	postID := r.PathValue("postId")
	var req sendCodeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.SendCode(r.Context(), appcomment.SendCodeInput{
		PostID: postID, Email: req.Email,
	}); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "验证码已发送")
}

// hashIP 把客户端 IP 转成 SHA256 hex（即 comments.ip_hash 列存的值）。
//
// 为什么不存明文 IP：兼顾反垃圾/配额识别与隐私（IP 属于个人信息）。
// 为什么用 SHA256 而非可逆加密：配额只需要判断「同一身份」，不需要还原 IP；
// 单向 hash 足够且泄露风险更低。
func hashIP(ip string) string {
	if ip == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(ip))
	return hex.EncodeToString(sum[:])
}

type adminReplyRequest struct {
	Body          string `json:"body" validate:"required"`
	ApproveParent bool   `json:"approve_parent"`
}

// AdminReply 后台审核员回复评论（可选同步将父评论审核通过）
func (h *Handler) AdminReply(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req adminReplyRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	userID := interfacesmw.GetUserIDFromContext(r)
	if userID == "" {
		response.RespondError(w, r, shared.Unauthorized("请先登录"))
		return
	}
	in := appcomment.AdminReplyInput{
		ParentID:      id,
		UserID:        userID,
		Body:          req.Body,
		ApproveParent: req.ApproveParent,
		IPHash:        hashIP(middleware.GetClientIP(r)),
		UserAgent:     r.UserAgent(),
	}
	if h.users != nil {
		uid, err := shared.ParseID(userID)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		u, err := h.users.FindByID(r.Context(), uid)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		in.AuthorName = u.Username().String()
		in.AuthorEmail = u.Email().String()
		in.AvatarURL = u.AvatarURL()
	}
	res, err := h.svc.AdminReply(r.Context(), in)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, res)
}

type blacklistAuthorRequest struct {
	Kind   domainmod.BlacklistKind `json:"kind" validate:"required,oneof=ip_hash email email_domain"`
	Reason string                  `json:"reason"`
}

// BlacklistAuthor 将评论作者的 IP Hash / 邮箱 / 邮箱域名一键加入内容风控黑名单。
func (h *Handler) BlacklistAuthor(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req blacklistAuthorRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	entry, err := h.svc.BlacklistAuthor(r.Context(), id, req.Kind, req.Reason)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, entry)
}

// Approve 审核通过
func (h *Handler) Approve(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.svc.Approve(r.Context(), id); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "评论已审核通过")
}

// MarkSpam 标记垃圾
func (h *Handler) MarkSpam(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.svc.MarkSpam(r.Context(), id); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "评论已标记为垃圾")
}

// Delete 删除评论
func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.svc.Delete(r.Context(), id); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "评论已删除")
}

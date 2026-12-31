package upload

import (
	"context"
	"fmt"
	"strings"
	"time"

	"violet-api/internal/domain/shared"
)

// 素材引用归属模块常量（owner_type）。
const (
	RefOwnerPost           = "post"
	RefOwnerPostVersion    = "post_version"
	RefOwnerSeries         = "series"
	RefOwnerComment        = "comment"
	RefOwnerTweet          = "tweet"
	RefOwnerTweetComment   = "tweet_comment"
	RefOwnerChatMessage    = "chat_message"
	RefOwnerChatBot        = "chat_bot"
	RefOwnerNote           = "note"
	RefOwnerDiary          = "diary"
	RefOwnerGallery        = "gallery"
	RefOwnerPersona        = "persona"
	RefOwnerUser           = "user"
	RefOwnerSiteSetting    = "site_setting"
	RefOwnerFriendLink     = "friendlink"
	RefOwnerProject        = "project"
	RefOwnerRoadmapItem    = "roadmap_item"
	RefOwnerResume         = "resume"
	RefOwnerResumeRevision = "resume_revision"
	RefOwnerAnnouncement   = "announcement"
	RefOwnerEmojiGroup     = "emoji_group"
	RefOwnerEmoji          = "emoji"
)

// RefFieldChatVideo 视频消息各档清晰度的引用字段前缀，后面接哪一档。
const RefFieldChatVideo = "video_"

// 素材引用保护级别常量（protection）。
//
// 四类引用均阻止删除素材；draft/published/history 在展示层额外标记对应版本态与受保护语义。
const (
	RefProtectionActive    = "active"
	RefProtectionDraft     = "draft"
	RefProtectionPublished = "published"
	RefProtectionHistory   = "history"
)

// 核对任务状态常量。
const (
	AuditStatusRunning   = "running"
	AuditStatusCompleted = "completed"
	AuditStatusPartial   = "partial"
	AuditStatusFailed    = "failed"
)

// 孤儿预览候选状态常量。
const (
	OrphanStateEligible     = "eligible"
	OrphanStateProtected    = "protected"
	OrphanStateUndetermined = "undetermined"
)

// DefaultOrphanProtectionDays 孤儿候选默认保护期（天），从最后一次解除引用或上传时间起算。
const DefaultOrphanProtectionDays = 30

// ErrFileDeleting 素材正被清理或删除流程原子占用，禁止并发建立新引用。
var ErrFileDeleting = shared.Conflict("素材正在被删除或清理占用，无法引用")

// ErrFileAlreadyDeleted 素材已进入删除状态，禁止建立新引用。
var ErrFileAlreadyDeleted = shared.Conflict("素材已删除，无法引用")

// MediaReference 一条权威素材持有记录，以 (file_id, owner_type, owner_id, field) 唯一标识。
type MediaReference struct {
	// ID 引用记录唯一标识
	ID shared.ID
	// FileID 被引用的素材 ID
	FileID shared.ID
	// OwnerType 持有该素材的业务模块标识（如 post / chat_bot / gallery）
	OwnerType string
	// OwnerID 持有实体的主键字符串（UUID、自增 ID 或设置键名）
	OwnerID string
	// Field 持有该素材的具体字段名（如 cover_image / content / avatar）
	Field string
	// Protection 保护级别：active / draft / published / history
	Protection string
	// OwnerTitle 面向管理员展示的持有者标题快照
	OwnerTitle string
	// OwnerHref 后台跳转链接，空串表示无直接跳转页
	OwnerHref string
	// CreatedAt 首次登记时间
	CreatedAt time.Time
	// UpdatedAt 最近确认时间
	UpdatedAt time.Time
}

// ReferenceSource 声明一次幂等同步的归属上下文（(OwnerType, OwnerID, Field) 为同步作用域）。
type ReferenceSource struct {
	// OwnerType 业务模块标识
	OwnerType string
	// OwnerID 业务实体标识
	OwnerID string
	// Field 业务字段标识
	Field string
	// Protection 保护级别（为空时默认 active）
	Protection string
	// OwnerTitle 展示标题快照
	OwnerTitle string
	// OwnerHref 后台直达路径
	OwnerHref string
}

// ReferenceTarget 声明归属上下文当前持有的素材目标集合（支持 ID、URL 与富文本混合输入）。
type ReferenceTarget struct {
	// FileIDs 直接以素材 UUID 引用的列表
	FileIDs []shared.ID
	// URLs 单值或列表形式的 URL 字符串（自动做本地路径归一）
	URLs []string
	// Texts Markdown / HTML 等富文本内容（自动提取并归一其中的本地 URL）
	Texts []string
}

// ReferenceAudit 一次全站引用核对与存量回填运行记录。
type ReferenceAudit struct {
	// ID 核对批次 ID
	ID shared.ID
	// Status 运行状态：running / completed / partial / failed
	Status string
	// StartedAt 开始时间
	StartedAt time.Time
	// CompletedAt 结束时间（运行中为 nil）
	CompletedAt *time.Time
	// CheckedSources 本次成功核对的来源名称清单
	CheckedSources []string
	// FailedSources 本次核对失败的来源与原因说明
	FailedSources []FailedReferenceSource
	// ScannedFiles 扫描到的就绪素材总数
	ScannedFiles int
	// TotalReferences 本次核对后有效持有记录总数
	TotalReferences int
	// UnresolvedCount 无法精确归一到本地素材的引用条目数
	UnresolvedCount int
	// ErrorMessage 整体异常说明
	ErrorMessage string
}

// FailedReferenceSource 单个来源核对失败记录。
type FailedReferenceSource struct {
	// Source 失败的来源标识
	Source string `json:"source"`
	// Error 失败原因
	Error string `json:"error"`
}

// UnresolvedReference 无法精确归一到 files.id 的本地或疑似本地外链引用。
type UnresolvedReference struct {
	// ID 记录唯一标识
	ID shared.ID
	// AuditID 所属核对批次 ID
	AuditID shared.ID
	// OwnerType 来源业务模块标识
	OwnerType string
	// OwnerID 来源业务实体标识
	OwnerID string
	// Field 来源字段名
	Field string
	// OwnerTitle 来源展示标题
	OwnerTitle string
	// OwnerHref 后台跳转链接
	OwnerHref string
	// RawURL 原始内容中出现的未归一 URL
	RawURL string
	// CandidateFileID 若按文件名/路径尾部疑似匹配到某个素材，则记录其 ID 并阻止该素材成为可清理候选
	CandidateFileID *shared.ID
	// Reason 无法判定的具体原因
	Reason string
	// CreatedAt 发现时间
	CreatedAt time.Time
}

// OrphanPreviewFilter 孤儿候选预览筛选参数。
type OrphanPreviewFilter struct {
	// ProtectionDays 保护期天数，<=0 时回落 DefaultOrphanProtectionDays
	ProtectionDays int
	// State 筛选状态：all / eligible / protected / undetermined
	State string
}

// OrphanPreviewSummary 孤儿预览汇总统计。
type OrphanPreviewSummary struct {
	// EligibleCount 超过保护期、零引用且已核对的可清理素材数
	EligibleCount int
	// EligibleBytes 预计可释放字节数
	EligibleBytes int64
	// ProtectedCount 零引用已核对但仍在保护期内的素材数
	ProtectedCount int
	// ProtectedBytes 保护期内素材总字节数
	ProtectedBytes int64
	// UndeterminedCount 核对未完成或存在未归一疑似引用的无法判定素材数
	UndeterminedCount int
	// UndeterminedBytes 无法判定素材总字节数
	UndeterminedBytes int64
}

// OrphanCandidate 单条孤儿预览候选条目。
type OrphanCandidate struct {
	// File 关联的素材聚合根
	File *File
	// State 候选分类：eligible / protected / undetermined
	State string
	// Reason 面向管理员的候选依据或无法判定原因
	Reason string
	// AgeDays 自计龄起点（最后解除引用或上传时刻）已过天数
	AgeDays int
	// RemainingDays 距保护期满还剩天数（可清理/无法判定为 0）
	RemainingDays int
	// ReferenceCount 当前登记表中的引用数（正常为 0；异常漂移时用于诊断）
	ReferenceCount int
	// UnresolvedHints 关联到该素材的未归一疑似 URL 列表
	UnresolvedHints []UnresolvedReference
}

// OrphanPreviewResult 只读孤儿预览结果。
type OrphanPreviewResult struct {
	// Audit 最近一次全站核对记录（尚未执行过核对时为 nil）
	Audit *ReferenceAudit
	// ProtectionDays 本次预览使用的保护期天数
	ProtectionDays int
	// Summary 各类候选计数与字节汇总
	Summary OrphanPreviewSummary
	// Items 当前页候选条目
	Items []OrphanCandidate
	// Page 当前页码
	Page int
	// Limit 每页条数
	Limit int
	// Total 当前筛选条件下的总条数
	Total int64
	// Unresolved 最近一次核对发现的未归一 URL 列表（最多返回前 50 条供排障）
	Unresolved []UnresolvedReference
}

// DeleteBlockedInfo 批量删除或单删被拦截时的明细。
type DeleteBlockedInfo struct {
	// FileID 被拦截的素材 ID
	FileID shared.ID
	// OriginalName 原始文件名
	OriginalName string
	// RefCount 当前有效持有来源数
	RefCount int
	// Reason 可直接呈现给操作者的拦截原因（含持有来源摘要）
	Reason string
	// References 持有来源摘要列表
	References []MediaReference
}

// ReferenceSyncer 各内容拥有模块维护素材引用的统一端口。
type ReferenceSyncer interface {
	// SyncOwnerField 幂等同步 (OwnerType, OwnerID, Field) 持有的全部本地素材引用。
	// 若目标素材正处于 deleting/deleted 状态则原子返回冲突错误，绝不让内容保存成功后引用失效。
	SyncOwnerField(ctx context.Context, src ReferenceSource, target ReferenceTarget, derefReason string) error
	// ClearOwner 清除指定 (OwnerType, OwnerID) 的全部素材引用（内容硬删或吊销时调用）。
	ClearOwner(ctx context.Context, ownerType, ownerID, derefReason string) error
}

// ReferenceRepository 素材引用登记、全站核对与孤儿预览仓储接口。
type ReferenceRepository interface {
	ReferenceSyncer
	// ListByFileID 查询指定素材的全部持有来源记录。
	ListByFileID(ctx context.Context, fileID shared.ID) ([]MediaReference, error)
	// ListUnresolvedByFileID 查询最近一次核对中疑似指向该素材的未归一 URL。
	ListUnresolvedByFileID(ctx context.Context, fileID shared.ID) ([]UnresolvedReference, error)
	// SoftDeleteIfUnreferenced 在事务内行锁素材、复核零引用并原子转入软删态（status='deleted'）；
	// 若存在持有来源则返回携带来源明细的 Conflict 错误，不硬删 DB 记录也不删物理文件。
	SoftDeleteIfUnreferenced(ctx context.Context, fileID shared.ID, ownerCheck *shared.ID) (*DeleteBlockedInfo, error)
	// ClaimForDelete 原子将无引用就绪素材从 ready 占为 deleting（与 SyncOwnerField 互斥竞争）。
	ClaimForDelete(ctx context.Context, fileID shared.ID) error
	// ReleaseDeleteClaim 释放 deleting 占用回到 ready（删除取消或失败回退时调用）。
	ReleaseDeleteClaim(ctx context.Context, fileID shared.ID) error
	// ReconcileAll 扫描全站已登记来源表，幂等回填 media_references 与 files.ref_count，并产出核对记录。
	ReconcileAll(ctx context.Context) (*ReferenceAudit, error)
	// LatestAudit 返回最近一次全站核对记录（不存在时返回 nil, nil）。
	LatestAudit(ctx context.Context) (*ReferenceAudit, error)
	// LatestCompletedAudit 返回最近一次状态为 completed 的全站核对记录（不存在时返回 nil, nil）。
	LatestCompletedAudit(ctx context.Context) (*ReferenceAudit, error)
	// PreviewOrphans 纯只读计算孤儿候选分类、保护期与预计释放空间。
	PreviewOrphans(ctx context.Context, filter OrphanPreviewFilter, q shared.PageQuery) (*OrphanPreviewResult, error)
}

// ReferenceKindLabel 返回面向操作者的中文来源类型标签。
func ReferenceKindLabel(ownerType, field string) string {
	switch ownerType {
	case RefOwnerPost:
		switch field {
		case "cover_image":
			return "文章封面"
		case "content":
			return "文章正文"
		default:
			return "文章"
		}
	case RefOwnerPostVersion:
		return "文章可恢复历史"
	case RefOwnerSeries:
		if field == "cover_image" {
			return "系列封面"
		}
		return "系列简介"
	case RefOwnerComment:
		if field == "pictures" {
			return "评论配图"
		}
		return "评论正文"
	case RefOwnerTweet:
		if field == "images" {
			return "推文配图"
		}
		return "推文正文"
	case RefOwnerTweetComment:
		if field == "pictures" {
			return "推文评论配图"
		}
		return "推文评论"
	case RefOwnerChatMessage:
		return "聊天媒体消息"
	case RefOwnerChatBot:
		return "Bot 头像"
	case RefOwnerNote:
		return "手记正文"
	case RefOwnerDiary:
		return "莫芙日记"
	case RefOwnerGallery:
		switch field {
		case "working_item":
			return "图集工作稿"
		case "published_item":
			return "图集公开版本"
		default:
			return "图集"
		}
	case RefOwnerPersona:
		switch field {
		case "avatar":
			return "人设头像"
		case "images":
			return "人设设定图"
		default:
			return "人设档案"
		}
	case RefOwnerUser:
		if field == "cover_url" {
			return "用户主页封面"
		}
		return "用户头像"
	case RefOwnerSiteSetting:
		return "站点设置"
	case RefOwnerFriendLink:
		return "友链图标"
	case RefOwnerProject:
		if field == "image_url" {
			return "项目封面"
		}
		return "项目简介"
	case RefOwnerRoadmapItem:
		return "项目路线图"
	case RefOwnerResume:
		switch field {
		case "draft_doc":
			return "简历工作稿头像"
		case "published_doc":
			return "简历公开版头像"
		default:
			return "简历"
		}
	case RefOwnerResumeRevision:
		return "简历历史快照"
	case RefOwnerAnnouncement:
		if field == "cover_image" {
			return "公告封面"
		}
		return "公告正文"
	case RefOwnerEmojiGroup:
		return "表情分组封面"
	case RefOwnerEmoji:
		return "系统表情"
	default:
		return ownerType
	}
}

// FormatInUseMessage 构造可读且指出持有来源的冲突错误信息。
func FormatInUseMessage(refs []MediaReference) string {
	if len(refs) == 0 {
		return ErrFileInUse.Message
	}
	parts := make([]string, 0, min(3, len(refs)))
	for i, r := range refs {
		if i >= 3 {
			break
		}
		kind := ReferenceKindLabel(r.OwnerType, r.Field)
		title := strings.TrimSpace(r.OwnerTitle)
		if title != "" {
			parts = append(parts, fmt.Sprintf("%s「%s」", kind, title))
		} else {
			parts = append(parts, kind)
		}
	}
	suffix := ""
	if len(refs) > 3 {
		suffix = fmt.Sprintf(" 等 %d 处", len(refs))
	}
	return fmt.Sprintf("素材正在被 %d 处使用（%s%s），请先解除引用后再删除", len(refs), strings.Join(parts, "、"), suffix)
}

// FormatUnresolvedBlockMessage 构造因存在疑似指向该素材的未归一路径而拦截删除的说明。
func FormatUnresolvedBlockMessage(items []UnresolvedReference) string {
	if len(items) == 0 {
		return "存在疑似指向该素材的未归一路径，请先核实并修正对应内容后再删除"
	}
	parts := make([]string, 0, min(3, len(items)))
	for i, item := range items {
		if i >= 3 {
			break
		}
		kind := ReferenceKindLabel(item.OwnerType, item.Field)
		title := strings.TrimSpace(item.OwnerTitle)
		if title != "" {
			parts = append(parts, fmt.Sprintf("%s「%s」", kind, title))
		} else {
			parts = append(parts, kind)
		}
	}
	suffix := ""
	if len(items) > 3 {
		suffix = fmt.Sprintf(" 等 %d 处", len(items))
	}
	return fmt.Sprintf("存在 %d 处疑似指向该素材的未归一路径（%s%s），请先核实或修正引用并重新核对后再删除", len(items), strings.Join(parts, "、"), suffix)
}

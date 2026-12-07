package media

import (
	"context"
	"sync"
	"time"

	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
)

// MediaReferenceDTO 单条素材持有来源读模型。
type MediaReferenceDTO struct {
	ID          string `json:"id"`
	OwnerType   string `json:"owner_type"`
	OwnerID     string `json:"owner_id"`
	Field       string `json:"field"`
	KindLabel   string `json:"kind_label"`
	Protection  string `json:"protection"`
	IsProtected bool   `json:"is_protected"`
	OwnerTitle  string `json:"owner_title"`
	OwnerHref   string `json:"owner_href,omitempty"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

// UnresolvedReferenceDTO 无法精确归一到本地素材的 URL 明细。
type UnresolvedReferenceDTO struct {
	ID              string  `json:"id"`
	OwnerType       string  `json:"owner_type"`
	OwnerID         string  `json:"owner_id"`
	Field           string  `json:"field"`
	KindLabel       string  `json:"kind_label"`
	OwnerTitle      string  `json:"owner_title"`
	OwnerHref       string  `json:"owner_href,omitempty"`
	RawURL          string  `json:"raw_url"`
	CandidateFileID *string `json:"candidate_file_id,omitempty"`
	Reason          string  `json:"reason"`
	CreatedAt       string  `json:"created_at"`
}

// FileReferencesDTO 单素材详情及全部持有来源读模型。
type FileReferencesDTO struct {
	File              FileDTO                  `json:"file"`
	References        []MediaReferenceDTO      `json:"references"`
	Unresolved        []UnresolvedReferenceDTO `json:"unresolved"`
	CanDelete         bool                     `json:"can_delete"`
	DeleteBlockReason string                   `json:"delete_block_reason,omitempty"`
}

// ReferenceAuditDTO 全站引用核对批次读模型。
type ReferenceAuditDTO struct {
	ID              string                               `json:"id"`
	Status          string                               `json:"status"`
	StartedAt       string                               `json:"started_at"`
	CompletedAt     *string                              `json:"completed_at,omitempty"`
	CheckedSources  []string                             `json:"checked_sources"`
	FailedSources   []domainupload.FailedReferenceSource `json:"failed_sources"`
	ScannedFiles    int                                  `json:"scanned_files"`
	TotalReferences int                                  `json:"total_references"`
	UnresolvedCount int                                  `json:"unresolved_count"`
	ErrorMessage    string                               `json:"error_message,omitempty"`
}

// OrphanPreviewSummaryDTO 孤儿候选汇总指标。
type OrphanPreviewSummaryDTO struct {
	EligibleCount     int   `json:"eligible_count"`
	EligibleBytes     int64 `json:"eligible_bytes"`
	ProtectedCount    int   `json:"protected_count"`
	ProtectedBytes    int64 `json:"protected_bytes"`
	UndeterminedCount int   `json:"undetermined_count"`
	UndeterminedBytes int64 `json:"undetermined_bytes"`
}

// OrphanCandidateDTO 单条孤儿预览候选读模型。
type OrphanCandidateDTO struct {
	File            FileDTO                  `json:"file"`
	State           string                   `json:"state"`
	Reason          string                   `json:"reason"`
	AgeDays         int                      `json:"age_days"`
	RemainingDays   int                      `json:"remaining_days"`
	ReferenceCount  int                      `json:"reference_count"`
	UnresolvedHints []UnresolvedReferenceDTO `json:"unresolved_hints,omitempty"`
}

// OrphanPreviewDTO 只读孤儿预览完整响应。
type OrphanPreviewDTO struct {
	Audit          *ReferenceAuditDTO       `json:"audit"`
	ProtectionDays int                      `json:"protection_days"`
	Summary        OrphanPreviewSummaryDTO  `json:"summary"`
	Items          []OrphanCandidateDTO     `json:"items"`
	Page           int                      `json:"page"`
	Limit          int                      `json:"limit"`
	Total          int64                    `json:"total"`
	Unresolved     []UnresolvedReferenceDTO `json:"unresolved"`
}

// DeleteBlockedItemDTO 批量删除中被引用拦截的素材明细。
type DeleteBlockedItemDTO struct {
	FileID       string              `json:"file_id"`
	OriginalName string              `json:"original_name"`
	RefCount     int                 `json:"ref_count"`
	Reason       string              `json:"reason"`
	References   []MediaReferenceDTO `json:"references,omitempty"`
}

// BatchDeleteResult 批量删除结果（保留 deleted 字段兼容既有消费方）。
type BatchDeleteResult struct {
	Deleted int                    `json:"deleted"`
	Skipped int                    `json:"skipped"`
	Blocked []DeleteBlockedItemDTO `json:"blocked"`
}

// ReferenceService 素材引用维护、全站核对回填与只读孤儿预览用例服务。
type ReferenceService struct {
	fileRepo domainupload.FileRepository
	refRepo  domainupload.ReferenceRepository

	reconcileMu      sync.Mutex
	reconcileRunning bool
}

// NewReferenceService 构造素材引用服务。
func NewReferenceService(fileRepo domainupload.FileRepository, refRepo domainupload.ReferenceRepository) *ReferenceService {
	return &ReferenceService{fileRepo: fileRepo, refRepo: refRepo}
}

// SyncOwnerField 实现 domainupload.ReferenceSyncer，供各业务模块实时维护素材引用。
func (s *ReferenceService) SyncOwnerField(ctx context.Context, src domainupload.ReferenceSource, target domainupload.ReferenceTarget, derefReason string) error {
	if s == nil || s.refRepo == nil {
		return nil
	}
	return s.refRepo.SyncOwnerField(ctx, src, target, derefReason)
}

// ClearOwner 实现 domainupload.ReferenceSyncer，清除指定业务实体持有的全部素材引用。
func (s *ReferenceService) ClearOwner(ctx context.Context, ownerType, ownerID, derefReason string) error {
	if s == nil || s.refRepo == nil {
		return nil
	}
	return s.refRepo.ClearOwner(ctx, ownerType, ownerID, derefReason)
}

// GetFileReferences 查询单个素材的完整持有来源与可删除性判断。
func (s *ReferenceService) GetFileReferences(ctx context.Context, fileID string) (*FileReferencesDTO, error) {
	if s == nil || s.refRepo == nil {
		return nil, shared.Internal("素材引用服务未启用", nil)
	}
	fid, err := shared.ParseID(fileID)
	if err != nil {
		return nil, err
	}
	f, err := s.fileRepo.FindByID(ctx, fid)
	if err != nil {
		return nil, err
	}
	refs, err := s.refRepo.ListByFileID(ctx, fid)
	if err != nil {
		return nil, err
	}
	unresolved, err := s.refRepo.ListUnresolvedByFileID(ctx, fid)
	if err != nil {
		return nil, err
	}
	completedAudit, err := s.refRepo.LatestCompletedAudit(ctx)
	if err != nil {
		return nil, err
	}

	refDTOs := make([]MediaReferenceDTO, 0, len(refs))
	for _, r := range refs {
		refDTOs = append(refDTOs, mediaRefToDTO(r))
	}
	unresolvedDTOs := make([]UnresolvedReferenceDTO, 0, len(unresolved))
	for _, u := range unresolved {
		unresolvedDTOs = append(unresolvedDTOs, unresolvedRefToDTO(u))
	}

	verifyBlockReason := ""
	if completedAudit == nil {
		if f.RefVerifiedAt() == nil {
			verifyBlockReason = "尚未完成首次全站素材引用核对，为防误删存量被引用素材，请先执行全站引用核对后再删除"
		}
	} else if f.RefVerifiedAt() == nil && f.CreatedAt().Before(completedAudit.StartedAt) {
		verifyBlockReason = "该素材尚未完成全站引用核对，请先重新执行全站引用核对后再删除"
	}

	canDelete := f.Status() == domainupload.StatusReady && f.DeletedAt() == nil &&
		len(refs) == 0 && len(unresolved) == 0 && f.RefCount() == 0 && verifyBlockReason == ""
	blockReason := ""
	switch {
	case f.Status() == domainupload.StatusDeleted || f.DeletedAt() != nil:
		blockReason = "素材已进入软删除延迟清理状态"
	case f.Status() == domainupload.StatusDeleting:
		blockReason = "素材正被其他清理或删除流程占用"
	case len(refs) > 0:
		blockReason = domainupload.FormatInUseMessage(refs)
	case f.RefCount() > 0:
		blockReason = "素材存在未核对的引用计数，请先执行全站引用核对"
	case verifyBlockReason != "":
		blockReason = verifyBlockReason
	case len(unresolved) > 0:
		blockReason = domainupload.FormatUnresolvedBlockMessage(unresolved)
	}

	return &FileReferencesDTO{
		File:              fileToDTO(f),
		References:        refDTOs,
		Unresolved:        unresolvedDTOs,
		CanDelete:         canDelete,
		DeleteBlockReason: blockReason,
	}, nil
}

// ReconcileAll 触发一次全站素材引用核对与存量回填（单飞防重入）。
func (s *ReferenceService) ReconcileAll(ctx context.Context) (*ReferenceAuditDTO, error) {
	if s == nil || s.refRepo == nil {
		return nil, shared.Internal("素材引用服务未启用", nil)
	}
	s.reconcileMu.Lock()
	if s.reconcileRunning {
		s.reconcileMu.Unlock()
		return nil, shared.Conflict("已有素材引用核对任务正在执行，请稍后再试")
	}
	s.reconcileRunning = true
	s.reconcileMu.Unlock()
	defer func() {
		s.reconcileMu.Lock()
		s.reconcileRunning = false
		s.reconcileMu.Unlock()
	}()

	audit, err := s.refRepo.ReconcileAll(ctx)
	if err != nil {
		return nil, err
	}
	dto := auditToDTO(*audit)
	return &dto, nil
}

// PreviewOrphansInput 孤儿预览查询入参。
type PreviewOrphansInput struct {
	ProtectionDays int
	State          string
}

// PreviewOrphans 纯只读获取孤儿素材候选列表与汇总。
func (s *ReferenceService) PreviewOrphans(ctx context.Context, in PreviewOrphansInput, q shared.PageQuery) (*OrphanPreviewDTO, error) {
	if s == nil || s.refRepo == nil {
		return nil, shared.Internal("素材引用服务未启用", nil)
	}
	res, err := s.refRepo.PreviewOrphans(ctx, domainupload.OrphanPreviewFilter{
		ProtectionDays: in.ProtectionDays,
		State:          in.State,
	}, q)
	if err != nil {
		return nil, err
	}

	var auditDTO *ReferenceAuditDTO
	if res.Audit != nil {
		a := auditToDTO(*res.Audit)
		auditDTO = &a
	}
	items := make([]OrphanCandidateDTO, 0, len(res.Items))
	for _, it := range res.Items {
		hints := make([]UnresolvedReferenceDTO, 0, len(it.UnresolvedHints))
		for _, h := range it.UnresolvedHints {
			hints = append(hints, unresolvedRefToDTO(h))
		}
		items = append(items, OrphanCandidateDTO{
			File:            fileToDTO(it.File),
			State:           it.State,
			Reason:          it.Reason,
			AgeDays:         it.AgeDays,
			RemainingDays:   it.RemainingDays,
			ReferenceCount:  it.ReferenceCount,
			UnresolvedHints: hints,
		})
	}
	unresolved := make([]UnresolvedReferenceDTO, 0, len(res.Unresolved))
	for _, u := range res.Unresolved {
		unresolved = append(unresolved, unresolvedRefToDTO(u))
	}

	return &OrphanPreviewDTO{
		Audit:          auditDTO,
		ProtectionDays: res.ProtectionDays,
		Summary: OrphanPreviewSummaryDTO{
			EligibleCount:     res.Summary.EligibleCount,
			EligibleBytes:     res.Summary.EligibleBytes,
			ProtectedCount:    res.Summary.ProtectedCount,
			ProtectedBytes:    res.Summary.ProtectedBytes,
			UndeterminedCount: res.Summary.UndeterminedCount,
			UndeterminedBytes: res.Summary.UndeterminedBytes,
		},
		Items:      items,
		Page:       res.Page,
		Limit:      res.Limit,
		Total:      res.Total,
		Unresolved: unresolved,
	}, nil
}

func mediaRefToDTO(r domainupload.MediaReference) MediaReferenceDTO {
	isProtected := r.Protection == domainupload.RefProtectionDraft ||
		r.Protection == domainupload.RefProtectionPublished ||
		r.Protection == domainupload.RefProtectionHistory
	return MediaReferenceDTO{
		ID:          r.ID.String(),
		OwnerType:   r.OwnerType,
		OwnerID:     r.OwnerID,
		Field:       r.Field,
		KindLabel:   domainupload.ReferenceKindLabel(r.OwnerType, r.Field),
		Protection:  r.Protection,
		IsProtected: isProtected,
		OwnerTitle:  r.OwnerTitle,
		OwnerHref:   r.OwnerHref,
		CreatedAt:   r.CreatedAt.Format(time.RFC3339),
		UpdatedAt:   r.UpdatedAt.Format(time.RFC3339),
	}
}

func unresolvedRefToDTO(u domainupload.UnresolvedReference) UnresolvedReferenceDTO {
	var cand *string
	if u.CandidateFileID != nil {
		s := u.CandidateFileID.String()
		cand = &s
	}
	return UnresolvedReferenceDTO{
		ID:              u.ID.String(),
		OwnerType:       u.OwnerType,
		OwnerID:         u.OwnerID,
		Field:           u.Field,
		KindLabel:       domainupload.ReferenceKindLabel(u.OwnerType, u.Field),
		OwnerTitle:      u.OwnerTitle,
		OwnerHref:       u.OwnerHref,
		RawURL:          u.RawURL,
		CandidateFileID: cand,
		Reason:          u.Reason,
		CreatedAt:       u.CreatedAt.Format(time.RFC3339),
	}
}

func auditToDTO(a domainupload.ReferenceAudit) ReferenceAuditDTO {
	var completed *string
	if a.CompletedAt != nil {
		s := a.CompletedAt.Format(time.RFC3339)
		completed = &s
	}
	return ReferenceAuditDTO{
		ID:              a.ID.String(),
		Status:          a.Status,
		StartedAt:       a.StartedAt.Format(time.RFC3339),
		CompletedAt:     completed,
		CheckedSources:  a.CheckedSources,
		FailedSources:   a.FailedSources,
		ScannedFiles:    a.ScannedFiles,
		TotalReferences: a.TotalReferences,
		UnresolvedCount: a.UnresolvedCount,
		ErrorMessage:    a.ErrorMessage,
	}
}

var _ domainupload.ReferenceSyncer = (*ReferenceService)(nil)

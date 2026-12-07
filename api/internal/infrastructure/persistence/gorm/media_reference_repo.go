package gorm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/domain/upload"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// MediaReferenceRepository 基于 GORM/PostgreSQL 实现权威素材引用登记、核对与孤儿预览。
type MediaReferenceRepository struct {
	db                   *gorm.DB
	uploadPrefix         string
	reconcileBeforeApply func() // 仅包内测试用于确定性复现核对扫描与应用之间的并发写入
}

// NewMediaReferenceRepository 构造素材引用仓储。
func NewMediaReferenceRepository(db *gorm.DB, uploadPrefix string) *MediaReferenceRepository {
	if strings.TrimSpace(uploadPrefix) == "" {
		uploadPrefix = "/uploads/"
	}
	return &MediaReferenceRepository{db: db, uploadPrefix: uploadPrefix}
}

func normalizeProtection(p string) string {
	switch p {
	case upload.RefProtectionDraft, upload.RefProtectionPublished, upload.RefProtectionHistory:
		return p
	default:
		return upload.RefProtectionActive
	}
}

func truncateString(s string, maxRunes int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) <= maxRunes {
		return string(r)
	}
	return string(r[:maxRunes])
}

func mediaRefToDomain(po model.MediaReference) upload.MediaReference {
	return upload.MediaReference{
		ID:         domainshared.IDFromUUID(po.ID),
		FileID:     domainshared.IDFromUUID(po.FileID),
		OwnerType:  po.OwnerType,
		OwnerID:    po.OwnerID,
		Field:      po.Field,
		Protection: po.Protection,
		OwnerTitle: po.OwnerTitle,
		OwnerHref:  po.OwnerHref,
		CreatedAt:  po.CreatedAt,
		UpdatedAt:  po.UpdatedAt,
	}
}

func unresolvedToDomain(po model.MediaUnresolvedReference) upload.UnresolvedReference {
	var cand *domainshared.ID
	if po.CandidateFileID != nil {
		id := domainshared.IDFromUUID(*po.CandidateFileID)
		cand = &id
	}
	return upload.UnresolvedReference{
		ID:              domainshared.IDFromUUID(po.ID),
		AuditID:         domainshared.IDFromUUID(po.AuditID),
		OwnerType:       po.OwnerType,
		OwnerID:         po.OwnerID,
		Field:           po.Field,
		OwnerTitle:      po.OwnerTitle,
		OwnerHref:       po.OwnerHref,
		RawURL:          po.RawURL,
		CandidateFileID: cand,
		Reason:          po.Reason,
		CreatedAt:       po.CreatedAt,
	}
}

func auditToDomain(po model.MediaReferenceAudit) upload.ReferenceAudit {
	var checked []string
	_ = json.Unmarshal(po.CheckedSources, &checked)
	if checked == nil {
		checked = []string{}
	}
	var failed []upload.FailedReferenceSource
	_ = json.Unmarshal(po.FailedSources, &failed)
	if failed == nil {
		failed = []upload.FailedReferenceSource{}
	}
	return upload.ReferenceAudit{
		ID:              domainshared.IDFromUUID(po.ID),
		Status:          po.Status,
		StartedAt:       po.StartedAt,
		CompletedAt:     po.CompletedAt,
		CheckedSources:  checked,
		FailedSources:   failed,
		ScannedFiles:    po.ScannedFiles,
		TotalReferences: po.TotalReferences,
		UnresolvedCount: po.UnresolvedCount,
		ErrorMessage:    po.ErrorMessage,
	}
}

// SyncOwnerField 幂等同步 (OwnerType, OwnerID, Field) 的全部本地素材引用。
//
// 并发与原子约束：在事务内对新增与受影响素材按 ID 升序加行写锁（FOR UPDATE）；
// 新增目标处于 deleting 或 deleted 状态时明确返回冲突错误，阻止「内容保存成功但引用失效」。
func (r *MediaReferenceRepository) SyncOwnerField(ctx context.Context, src upload.ReferenceSource, target upload.ReferenceTarget, derefReason string) error {
	if strings.TrimSpace(src.OwnerType) == "" || strings.TrimSpace(src.OwnerID) == "" || strings.TrimSpace(src.Field) == "" {
		return domainshared.BadRequest("素材引用归属参数不完整")
	}
	src.Protection = normalizeProtection(src.Protection)
	src.OwnerTitle = truncateString(src.OwnerTitle, 255)
	src.OwnerHref = truncateString(src.OwnerHref, 255)
	derefReason = truncateString(derefReason, 120)

	normalized := upload.ExtractAndNormalizeURLs(r.uploadPrefix, target.URLs, target.Texts)

	if tx, ok := gormTxFromContext(ctx); ok {
		return r.syncOwnerFieldTx(tx.WithContext(ctx), src, target.FileIDs, normalized.ManagedPaths, derefReason)
	}
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return r.syncOwnerFieldTx(tx, src, target.FileIDs, normalized.ManagedPaths, derefReason)
	})
}

func dbNow(db *gorm.DB) time.Time {
	var now time.Time
	if err := db.Raw("SELECT NOW()").Scan(&now).Error; err != nil || now.IsZero() {
		return time.Now()
	}
	return now
}

func (r *MediaReferenceRepository) syncOwnerFieldTx(
	tx *gorm.DB,
	src upload.ReferenceSource,
	explicitIDs []domainshared.ID,
	managedPaths []string,
	derefReason string,
) error {
	now := dbNow(tx)

	// 1. 解析目标 file_id 集合（显式 ID + URL/缩略图路径归一）
	desiredSet := make(map[uuid.UUID]struct{}, len(explicitIDs)+len(managedPaths))
	explicitSet := make(map[uuid.UUID]struct{}, len(explicitIDs))
	for _, id := range explicitIDs {
		if id.IsZero() {
			continue
		}
		u := id.UUID()
		desiredSet[u] = struct{}{}
		explicitSet[u] = struct{}{}
	}
	if len(managedPaths) > 0 {
		var matched []model.File
		if err := tx.Select("id").Where("url IN ? OR thumbnail IN ?", managedPaths, managedPaths).Find(&matched).Error; err != nil {
			return domainshared.Internal("按路径解析素材引用失败", err)
		}
		for _, m := range matched {
			desiredSet[m.ID] = struct{}{}
		}
	}

	// 2. 读取当前该 (owner_type, owner_id, field) 已登记的引用
	var existing []model.MediaReference
	if err := tx.Where("owner_type = ? AND owner_id = ? AND field = ?", src.OwnerType, src.OwnerID, src.Field).
		Find(&existing).Error; err != nil {
		return domainshared.Internal("查询现有素材引用失败", err)
	}
	existingSet := make(map[uuid.UUID]struct{}, len(existing))
	for _, e := range existing {
		existingSet[e.FileID] = struct{}{}
	}

	// 3. 收集全部受影响文件 ID 并按字典序加 FOR UPDATE 行锁，防并发死锁
	affectedSet := make(map[uuid.UUID]struct{}, len(desiredSet)+len(existingSet))
	for id := range desiredSet {
		affectedSet[id] = struct{}{}
	}
	for id := range existingSet {
		affectedSet[id] = struct{}{}
	}
	if len(affectedSet) == 0 {
		return nil
	}

	affectedIDs := sortedUUIDs(affectedSet)
	var lockedFiles []model.File
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("id IN ?", affectedIDs).
		Order("id ASC").
		Find(&lockedFiles).Error; err != nil {
		return domainshared.Internal("锁定受影响素材行失败", err)
	}
	lockedByID := make(map[uuid.UUID]model.File, len(lockedFiles))
	for _, f := range lockedFiles {
		lockedByID[f.ID] = f
	}

	// 4. 校验所有新增引用目标的原子状态约束（ready 且未软删）
	validDesired := make(map[uuid.UUID]struct{}, len(desiredSet))
	for id := range desiredSet {
		f, exists := lockedByID[id]
		if !exists {
			if _, isExplicit := explicitSet[id]; isExplicit {
				return upload.ErrFileNotFound
			}
			continue
		}
		_, alreadyHeld := existingSet[id]
		if !alreadyHeld {
			if f.Status == upload.StatusDeleting {
				return upload.ErrFileDeleting
			}
			if f.Status == upload.StatusDeleted || f.DeletedAt != nil {
				return upload.ErrFileAlreadyDeleted
			}
			if f.Status != upload.StatusReady {
				return domainshared.Conflict("素材尚未就绪，无法建立引用")
			}
		}
		validDesired[id] = struct{}{}
	}

	// 5. 删除已移除的引用
	var toRemove []uuid.UUID
	for id := range existingSet {
		if _, keep := validDesired[id]; !keep {
			toRemove = append(toRemove, id)
		}
	}
	if len(toRemove) > 0 {
		if err := tx.Where("owner_type = ? AND owner_id = ? AND field = ? AND file_id IN ?",
			src.OwnerType, src.OwnerID, src.Field, toRemove).
			Delete(&model.MediaReference{}).Error; err != nil {
			return domainshared.Internal("移除过期素材引用失败", err)
		}
	}

	// 6. 幂等 UPSERT 当前持有的引用
	for _, id := range sortedUUIDs(validDesired) {
		row := model.MediaReference{
			ID:         domainshared.NewID().UUID(),
			FileID:     id,
			OwnerType:  src.OwnerType,
			OwnerID:    src.OwnerID,
			Field:      src.Field,
			Protection: src.Protection,
			OwnerTitle: src.OwnerTitle,
			OwnerHref:  src.OwnerHref,
			CreatedAt:  now,
			UpdatedAt:  now,
		}
		if err := tx.Clauses(clause.OnConflict{
			Columns: []clause.Column{
				{Name: "file_id"},
				{Name: "owner_type"},
				{Name: "owner_id"},
				{Name: "field"},
			},
			DoUpdates: clause.Assignments(map[string]any{
				"protection":  src.Protection,
				"owner_title": src.OwnerTitle,
				"owner_href":  src.OwnerHref,
				"updated_at":  now,
			}),
		}).Create(&row).Error; err != nil {
			return domainshared.Internal("写入素材引用记录失败", err)
		}
	}

	// 7. 精确重算受影响文件的 ref_count 与最后解除引用时间/原因
	return recomputeFileRefCountsTx(tx, affectedIDs, lockedByID, derefReason, now)
}

// ClearOwner 清除指定 (ownerType, ownerID) 全部字段的引用并同步重算相关素材计数。
func (r *MediaReferenceRepository) ClearOwner(ctx context.Context, ownerType, ownerID, derefReason string) error {
	if strings.TrimSpace(ownerType) == "" || strings.TrimSpace(ownerID) == "" {
		return nil
	}
	derefReason = truncateString(derefReason, 120)
	if tx, ok := gormTxFromContext(ctx); ok {
		return r.clearOwnerTx(tx.WithContext(ctx), ownerType, ownerID, derefReason)
	}
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return r.clearOwnerTx(tx, ownerType, ownerID, derefReason)
	})
}

func (r *MediaReferenceRepository) clearOwnerTx(tx *gorm.DB, ownerType, ownerID, derefReason string) error {
	now := dbNow(tx)
	var existing []model.MediaReference
	if err := tx.Where("owner_type = ? AND owner_id = ?", ownerType, ownerID).Find(&existing).Error; err != nil {
		return domainshared.Internal("查询待清除素材引用失败", err)
	}
	if len(existing) == 0 {
		return nil
	}
	affectedSet := make(map[uuid.UUID]struct{}, len(existing))
	for _, e := range existing {
		affectedSet[e.FileID] = struct{}{}
	}
	affectedIDs := sortedUUIDs(affectedSet)

	var lockedFiles []model.File
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("id IN ?", affectedIDs).
		Order("id ASC").
		Find(&lockedFiles).Error; err != nil {
		return domainshared.Internal("锁定待解除引用素材失败", err)
	}
	lockedByID := make(map[uuid.UUID]model.File, len(lockedFiles))
	for _, f := range lockedFiles {
		lockedByID[f.ID] = f
	}

	if err := tx.Where("owner_type = ? AND owner_id = ?", ownerType, ownerID).
		Delete(&model.MediaReference{}).Error; err != nil {
		return domainshared.Internal("删除素材引用记录失败", err)
	}
	return recomputeFileRefCountsTx(tx, affectedIDs, lockedByID, derefReason, now)
}

func recomputeFileRefCountsTx(
	tx *gorm.DB,
	fileIDs []uuid.UUID,
	prevByID map[uuid.UUID]model.File,
	derefReason string,
	now time.Time,
) error {
	if len(fileIDs) == 0 {
		return nil
	}
	type countRow struct {
		FileID uuid.UUID `gorm:"column:file_id"`
		Cnt    int       `gorm:"column:cnt"`
	}
	var rows []countRow
	if err := tx.Table("media_references").
		Select("file_id, COUNT(*) AS cnt").
		Where("file_id IN ?", fileIDs).
		Group("file_id").
		Scan(&rows).Error; err != nil {
		return domainshared.Internal("重算素材引用计数失败", err)
	}
	counts := make(map[uuid.UUID]int, len(rows))
	for _, row := range rows {
		counts[row.FileID] = row.Cnt
	}

	for _, id := range fileIDs {
		prev, exists := prevByID[id]
		if !exists {
			continue
		}
		newCount := counts[id]
		updates := map[string]any{
			"ref_count":  newCount,
			"updated_at": now,
		}
		if newCount == 0 && prev.RefCount > 0 {
			updates["last_dereferenced_at"] = &now
			if derefReason != "" {
				updates["last_dereferenced_reason"] = derefReason
			}
		} else if newCount > 0 && prev.RefCount == 0 {
			// 重新被引用时清空上次解除引用原因，避免未来误导预览文案
			updates["last_dereferenced_reason"] = ""
		}
		if err := tx.Model(&model.File{}).Where("id = ?", id).Updates(updates).Error; err != nil {
			return domainshared.Internal("同步文件引用计数失败", err)
		}
	}
	return nil
}

// ListByFileID 查询指定素材的全部权威持有来源记录。
func (r *MediaReferenceRepository) ListByFileID(ctx context.Context, fileID domainshared.ID) ([]upload.MediaReference, error) {
	var rows []model.MediaReference
	if err := r.db.WithContext(ctx).
		Where("file_id = ?", fileID.UUID()).
		Order("created_at ASC, id ASC").
		Find(&rows).Error; err != nil {
		return nil, domainshared.Internal("查询素材持有来源失败", err)
	}
	result := make([]upload.MediaReference, 0, len(rows))
	for _, row := range rows {
		result = append(result, mediaRefToDomain(row))
	}
	return result, nil
}

func findLatestCompletedAuditTx(tx *gorm.DB) (*model.MediaReferenceAudit, error) {
	var auditPO model.MediaReferenceAudit
	err := tx.Where("status = ?", upload.AuditStatusCompleted).
		Order("completed_at DESC NULLS LAST, started_at DESC, id DESC").
		First(&auditPO).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, domainshared.Internal("查询最近已完成素材引用核对记录失败", err)
	}
	return &auditPO, nil
}

func checkVerificationBeforeDeleteTx(tx *gorm.DB, po model.File) (string, error) {
	completedAudit, err := findLatestCompletedAuditTx(tx)
	if err != nil {
		return "", err
	}
	if completedAudit == nil {
		if po.RefVerifiedAt == nil {
			return "尚未完成首次全站素材引用核对，为防误删存量被引用素材，请先执行全站引用核对后再删除", nil
		}
		return "", nil
	}
	// 存量早于最近一次完整核对开始前上传却仍未打标核对的素材，拒绝直接删除
	if po.RefVerifiedAt == nil && po.CreatedAt.Before(completedAudit.StartedAt) {
		return "该素材尚未完成全站引用核对，请先重新执行全站引用核对后再删除", nil
	}
	return "", nil
}

func findUnresolvedByFileIDTx(tx *gorm.DB, fileID uuid.UUID) ([]upload.UnresolvedReference, error) {
	auditPO, err := findLatestCompletedAuditTx(tx)
	if err != nil || auditPO == nil {
		return []upload.UnresolvedReference{}, err
	}
	var rows []model.MediaUnresolvedReference
	if err := tx.
		Where("audit_id = ? AND candidate_file_id = ?", auditPO.ID, fileID).
		Order("created_at DESC").
		Find(&rows).Error; err != nil {
		return nil, domainshared.Internal("查询素材未归一引用失败", err)
	}
	result := make([]upload.UnresolvedReference, 0, len(rows))
	for _, row := range rows {
		result = append(result, unresolvedToDomain(row))
	}
	return result, nil
}

// ListUnresolvedByFileID 查询最近一次全站核对中疑似指向该素材的未归一路径。
func (r *MediaReferenceRepository) ListUnresolvedByFileID(ctx context.Context, fileID domainshared.ID) ([]upload.UnresolvedReference, error) {
	return findUnresolvedByFileIDTx(r.db.WithContext(ctx), fileID.UUID())
}

// SoftDeleteIfUnreferenced 在事务内行锁素材、复核权威引用并原子软删（status=deleted）。
//
// 当素材仍被引用或存在疑似指向它的未归一路径时返回 (DeleteBlockedInfo, ConflictError)，指出具体来源；
// 当素材无引用时仅更新 status='deleted' 与 deleted_at，保留数据库记录供延迟清理追踪。
func (r *MediaReferenceRepository) SoftDeleteIfUnreferenced(ctx context.Context, fileID domainshared.ID, ownerCheck *domainshared.ID) (*upload.DeleteBlockedInfo, error) {
	var blocked *upload.DeleteBlockedInfo
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		now := dbNow(tx)
		var po model.File
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			First(&po, "id = ?", fileID.UUID()).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return upload.ErrFileNotFound
			}
			return domainshared.Internal("锁定待删除素材失败", err)
		}
		if ownerCheck != nil && po.OwnerID != ownerCheck.UUID() {
			return domainshared.Forbidden("无权删除他人上传的素材")
		}
		if po.Status == upload.StatusDeleted || po.DeletedAt != nil {
			return upload.ErrFileNotFound
		}
		if po.Status == upload.StatusDeleting {
			return upload.ErrFileDeleting
		}

		var refRows []model.MediaReference
		if err := tx.Where("file_id = ?", fileID.UUID()).Order("created_at ASC, id ASC").Find(&refRows).Error; err != nil {
			return domainshared.Internal("核验素材引用失败", err)
		}
		if len(refRows) > 0 || po.RefCount > 0 {
			refs := make([]upload.MediaReference, 0, len(refRows))
			for _, row := range refRows {
				refs = append(refs, mediaRefToDomain(row))
			}
			refCount := len(refs)
			if po.RefCount > refCount {
				refCount = po.RefCount
			}
			reason := upload.FormatInUseMessage(refs)
			if len(refs) == 0 {
				reason = fmt.Sprintf("素材当前存在 %d 处未核对引用计数，请先执行全站引用核对", po.RefCount)
			}
			blocked = &upload.DeleteBlockedInfo{
				FileID:       fileID,
				OriginalName: po.OriginalName,
				RefCount:     refCount,
				Reason:       reason,
				References:   refs,
			}
			return domainshared.Conflict(reason)
		}

		if verifyBlock, err := checkVerificationBeforeDeleteTx(tx, po); err != nil {
			return err
		} else if verifyBlock != "" {
			blocked = &upload.DeleteBlockedInfo{
				FileID:       fileID,
				OriginalName: po.OriginalName,
				RefCount:     0,
				Reason:       verifyBlock,
				References:   []upload.MediaReference{},
			}
			return domainshared.Conflict(verifyBlock)
		}

		unresolved, err := findUnresolvedByFileIDTx(tx, fileID.UUID())
		if err != nil {
			return err
		}
		if len(unresolved) > 0 {
			reason := upload.FormatUnresolvedBlockMessage(unresolved)
			blocked = &upload.DeleteBlockedInfo{
				FileID:       fileID,
				OriginalName: po.OriginalName,
				RefCount:     0,
				Reason:       reason,
				References:   []upload.MediaReference{},
			}
			return domainshared.Conflict(reason)
		}

		if err := tx.Model(&model.File{}).
			Where("id = ?", fileID.UUID()).
			Updates(map[string]any{
				"status":     upload.StatusDeleted,
				"deleted_at": &now,
				"updated_at": now,
			}).Error; err != nil {
			return domainshared.Internal("软删除素材失败", err)
		}
		return nil
	})
	return blocked, err
}

// ClaimForDelete 原子将无引用就绪素材从 ready 占为 deleting，防止并发新增引用。
func (r *MediaReferenceRepository) ClaimForDelete(ctx context.Context, fileID domainshared.ID) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		now := dbNow(tx)
		var po model.File
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			First(&po, "id = ?", fileID.UUID()).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return upload.ErrFileNotFound
			}
			return domainshared.Internal("锁定素材失败", err)
		}
		if po.Status == upload.StatusDeleting {
			return upload.ErrFileDeleting
		}
		if po.Status == upload.StatusDeleted || po.DeletedAt != nil {
			return upload.ErrFileAlreadyDeleted
		}
		if po.Status != upload.StatusReady {
			return domainshared.Conflict("素材不在就绪状态，无法占用清理")
		}
		var refRows []model.MediaReference
		if err := tx.Where("file_id = ?", fileID.UUID()).Find(&refRows).Error; err != nil {
			return domainshared.Internal("复核素材引用失败", err)
		}
		if len(refRows) > 0 || po.RefCount > 0 {
			refs := make([]upload.MediaReference, 0, len(refRows))
			for _, row := range refRows {
				refs = append(refs, mediaRefToDomain(row))
			}
			return domainshared.Conflict(upload.FormatInUseMessage(refs))
		}
		if verifyBlock, err := checkVerificationBeforeDeleteTx(tx, po); err != nil {
			return err
		} else if verifyBlock != "" {
			return domainshared.Conflict(verifyBlock)
		}
		unresolved, err := findUnresolvedByFileIDTx(tx, fileID.UUID())
		if err != nil {
			return err
		}
		if len(unresolved) > 0 {
			return domainshared.Conflict(upload.FormatUnresolvedBlockMessage(unresolved))
		}
		return tx.Model(&model.File{}).
			Where("id = ? AND status = ?", fileID.UUID(), upload.StatusReady).
			Updates(map[string]any{
				"status":     upload.StatusDeleting,
				"updated_at": now,
			}).Error
	})
}

// ReleaseDeleteClaim 释放 deleting 占用回到 ready。
func (r *MediaReferenceRepository) ReleaseDeleteClaim(ctx context.Context, fileID domainshared.ID) error {
	res := r.db.WithContext(ctx).Model(&model.File{}).
		Where("id = ? AND status = ?", fileID.UUID(), upload.StatusDeleting).
		Updates(map[string]any{
			"status":     upload.StatusReady,
			"updated_at": time.Now(),
		})
	if res.Error != nil {
		return domainshared.Internal("释放素材清理占用失败", res.Error)
	}
	return nil
}

// LatestAudit 返回最近一次全站核对记录。
func (r *MediaReferenceRepository) LatestAudit(ctx context.Context) (*upload.ReferenceAudit, error) {
	var po model.MediaReferenceAudit
	err := r.db.WithContext(ctx).Order("started_at DESC, id DESC").First(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, domainshared.Internal("查询最近素材核对记录失败", err)
	}
	a := auditToDomain(po)
	return &a, nil
}

// LatestCompletedAudit 返回最近一次状态为 completed 的全站核对记录。
func (r *MediaReferenceRepository) LatestCompletedAudit(ctx context.Context) (*upload.ReferenceAudit, error) {
	po, err := findLatestCompletedAuditTx(r.db.WithContext(ctx))
	if err != nil || po == nil {
		return nil, err
	}
	a := auditToDomain(*po)
	return &a, nil
}

// PreviewOrphans 纯只读计算全站零引用素材的孤儿候选分布（不修改任何内容或删除文件）。
func (r *MediaReferenceRepository) PreviewOrphans(ctx context.Context, filter upload.OrphanPreviewFilter, q domainshared.PageQuery) (*upload.OrphanPreviewResult, error) {
	q = q.Normalize()
	protectionDays := filter.ProtectionDays
	if protectionDays <= 0 {
		protectionDays = upload.DefaultOrphanProtectionDays
	}
	stateFilter := strings.TrimSpace(filter.State)
	if stateFilter == "" {
		stateFilter = "all"
	}

	audit, err := r.LatestAudit(ctx)
	if err != nil {
		return nil, err
	}
	auditComplete := audit != nil && audit.Status == upload.AuditStatusCompleted && len(audit.FailedSources) == 0

	// 1. 加载全部未软删文件（status IN (ready, deleting) 且 deleted_at IS NULL）
	var files []model.File
	if err := r.db.WithContext(ctx).
		Where("deleted_at IS NULL AND status IN ?", []string{upload.StatusReady, upload.StatusDeleting}).
		Order("created_at DESC, id DESC").
		Find(&files).Error; err != nil {
		return nil, domainshared.Internal("查询素材列表失败", err)
	}

	// 2. 一次性聚合权威 media_references 计数（绝不只信单列 files.ref_count）
	type refCountRow struct {
		FileID uuid.UUID `gorm:"column:file_id"`
		Cnt    int       `gorm:"column:cnt"`
	}
	var refRows []refCountRow
	if err := r.db.WithContext(ctx).Table("media_references").
		Select("file_id, COUNT(*) AS cnt").
		Group("file_id").
		Scan(&refRows).Error; err != nil {
		return nil, domainshared.Internal("聚合素材引用计数失败", err)
	}
	refCountByFile := make(map[uuid.UUID]int, len(refRows))
	for _, row := range refRows {
		refCountByFile[row.FileID] = row.Cnt
	}

	// 3. 加载最近一次已完成核对中的未归一 URL（运行中或失败批次不掩盖既有未归一提示）
	unresolvedAudit := audit
	if unresolvedAudit == nil || unresolvedAudit.Status != upload.AuditStatusCompleted {
		completedAudit, cerr := r.LatestCompletedAudit(ctx)
		if cerr != nil {
			return nil, cerr
		}
		if completedAudit != nil {
			unresolvedAudit = completedAudit
		}
	}
	unresolvedByFile := make(map[uuid.UUID][]upload.UnresolvedReference)
	var allUnresolved []upload.UnresolvedReference
	if unresolvedAudit != nil {
		var unresolvedRows []model.MediaUnresolvedReference
		if err := r.db.WithContext(ctx).
			Where("audit_id = ?", unresolvedAudit.ID.UUID()).
			Order("created_at DESC").
			Find(&unresolvedRows).Error; err != nil {
			return nil, domainshared.Internal("查询未归一引用失败", err)
		}
		for _, row := range unresolvedRows {
			u := unresolvedToDomain(row)
			if len(allUnresolved) < 50 {
				allUnresolved = append(allUnresolved, u)
			}
			if row.CandidateFileID != nil {
				unresolvedByFile[*row.CandidateFileID] = append(unresolvedByFile[*row.CandidateFileID], u)
			}
		}
	}
	if allUnresolved == nil {
		allUnresolved = []upload.UnresolvedReference{}
	}

	now := time.Now()
	summary := upload.OrphanPreviewSummary{}
	allCandidates := make([]upload.OrphanCandidate, 0)

	for _, po := range files {
		authoritativeCount := refCountByFile[po.ID]
		// 存在权威引用记录 → 正在被使用，不属于孤儿候选
		if authoritativeCount > 0 {
			continue
		}

		f, _ := fileToDomain(po)
		hints := unresolvedByFile[po.ID]

		// 计龄起点：优先最后一次解除引用时刻，从未被引用则取上传时刻
		ageOrigin := po.CreatedAt
		if po.LastDereferencedAt != nil {
			ageOrigin = *po.LastDereferencedAt
		}
		ageDays := int(math.Floor(now.Sub(ageOrigin).Hours() / 24))
		if ageDays < 0 {
			ageDays = 0
		}

		var state, reason string
		remainingDays := 0

		switch {
		case po.Status == upload.StatusDeleting:
			state = upload.OrphanStateUndetermined
			reason = "素材正被其他清理或删除流程占用"
		case po.RefCount != authoritativeCount:
			state = upload.OrphanStateUndetermined
			reason = fmt.Sprintf("聚合引用计数（%d）与权威登记表（%d）不一致，请先重新核对", po.RefCount, authoritativeCount)
		case !auditComplete || po.RefVerifiedAt == nil:
			state = upload.OrphanStateUndetermined
			if audit == nil {
				reason = "尚未完成全站引用核对，禁止将零计数直接判为可清理"
			} else if audit.Status != upload.AuditStatusCompleted || len(audit.FailedSources) > 0 {
				reason = "最近一次全站引用核对未完整通过，请处理失败来源后重新核对"
			} else {
				reason = "素材上传于上次全站核对之后或尚未复核，暂不能判为可清理"
			}
		case len(hints) > 0:
			state = upload.OrphanStateUndetermined
			reason = hints[0].Reason
		case ageDays < protectionDays:
			state = upload.OrphanStateProtected
			remainingDays = protectionDays - ageDays
			if po.LastDereferencedAt != nil {
				if po.LastDereferencedReason != "" {
					reason = fmt.Sprintf("零引用已核对 · 解除于 %d 天前（%s）", ageDays, po.LastDereferencedReason)
				} else {
					reason = fmt.Sprintf("零引用已核对 · 解除于 %d 天前", ageDays)
				}
			} else {
				reason = fmt.Sprintf("零引用已核对 · 上传于 %d 天前，尚在保护期内", ageDays)
			}
		default:
			state = upload.OrphanStateEligible
			if po.LastDereferencedAt != nil {
				if po.LastDereferencedReason != "" {
					reason = fmt.Sprintf("零引用已核对 · 最后一次解除：%s", po.LastDereferencedReason)
				} else {
					reason = fmt.Sprintf("零引用已核对 · 已解除引用 %d 天", ageDays)
				}
			} else {
				reason = "零引用已核对 · 上传后从未使用"
			}
		}

		switch state {
		case upload.OrphanStateEligible:
			summary.EligibleCount++
			summary.EligibleBytes += po.Size
		case upload.OrphanStateProtected:
			summary.ProtectedCount++
			summary.ProtectedBytes += po.Size
		default:
			summary.UndeterminedCount++
			summary.UndeterminedBytes += po.Size
		}

		if stateFilter == "all" || stateFilter == state {
			allCandidates = append(allCandidates, upload.OrphanCandidate{
				File:            f,
				State:           state,
				Reason:          reason,
				AgeDays:         ageDays,
				RemainingDays:   remainingDays,
				ReferenceCount:  authoritativeCount,
				UnresolvedHints: hints,
			})
		}
	}

	// 按可清理优先 → 保护期内 → 无法判定排序，同组内按年龄降序
	stateRank := func(s string) int {
		switch s {
		case upload.OrphanStateEligible:
			return 0
		case upload.OrphanStateProtected:
			return 1
		default:
			return 2
		}
	}
	sort.SliceStable(allCandidates, func(i, j int) bool {
		ri, rj := stateRank(allCandidates[i].State), stateRank(allCandidates[j].State)
		if ri != rj {
			return ri < rj
		}
		if allCandidates[i].AgeDays != allCandidates[j].AgeDays {
			return allCandidates[i].AgeDays > allCandidates[j].AgeDays
		}
		return allCandidates[i].File.Size() > allCandidates[j].File.Size()
	})

	total := int64(len(allCandidates))
	start := q.Offset()
	if start > len(allCandidates) {
		start = len(allCandidates)
	}
	end := start + q.Limit
	if end > len(allCandidates) {
		end = len(allCandidates)
	}
	pageItems := allCandidates[start:end]
	if pageItems == nil {
		pageItems = []upload.OrphanCandidate{}
	}

	return &upload.OrphanPreviewResult{
		Audit:          audit,
		ProtectionDays: protectionDays,
		Summary:        summary,
		Items:          pageItems,
		Page:           q.Page,
		Limit:          q.Limit,
		Total:          total,
		Unresolved:     allUnresolved,
	}, nil
}

func sortedUUIDs(set map[uuid.UUID]struct{}) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(set))
	for id := range set {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool {
		return ids[i].String() < ids[j].String()
	})
	return ids
}

func marshalJSONSlice(v any) datatypes.JSON {
	b, err := json.Marshal(v)
	if err != nil {
		return datatypes.JSON("[]")
	}
	return datatypes.JSON(b)
}

var _ upload.ReferenceRepository = (*MediaReferenceRepository)(nil)

package job

import (
	"context"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	"violet-api/internal/infrastructure/persistence/gorm/model"

	"gorm.io/gorm"
)

// CleanupJob 定时清理任务，负责清理过期的上传会话、孤立临时文件和已软删的物理文件
type CleanupJob struct {
	db       *gorm.DB // GORM 数据库实例
	chunkDir string   // 临时分片目录，如 uploads/tmp
}

// NewCleanupJob 创建定时清理任务实例。
// chunkDir 为分片目录；图片派生缓存有独立的维护生命周期。
func NewCleanupJob(db *gorm.DB, chunkDir string) *CleanupJob {
	return &CleanupJob{
		db:       db,
		chunkDir: chunkDir,
	}
}

// CleanExpiredSessions 清理过期的上传会话
// 查找 status=active 且已超过 expires_at 的会话，删除其临时目录并标记为 expired
func (j *CleanupJob) CleanExpiredSessions(ctx context.Context) (int, error) {
	var sessions []model.UploadSession

	err := j.db.WithContext(ctx).
		Where("status = ? AND expires_at < ?", model.SessionStatusActive, time.Now()).
		Find(&sessions).Error
	if err != nil {
		return 0, fmt.Errorf("查询过期会话失败: %w", err)
	}

	if len(sessions) == 0 {
		return 0, nil
	}

	cleaned := 0
	for _, s := range sessions {
		// 先 CAS 翻转状态 active→expired，仅当真正持有会话时才清理 tmp 目录，
		// 避免与并发 SaveChunk 竞态：若 CAS 未命中（会话已被其他流程改变），跳过。
		res := j.db.WithContext(ctx).Model(&model.UploadSession{}).
			Where("id = ? AND status = ?", s.ID, model.SessionStatusActive).
			Update("status", model.SessionStatusExpired)
		if res.Error != nil {
			log.Printf("清理: CAS 更新会话 %s 状态失败: %v", s.ID, res.Error)
			continue
		}
		if res.RowsAffected == 0 {
			// 会话状态已被其他流程改变，不属于本次清理
			continue
		}

		// 成功翻转后才删除临时分片目录
		if s.TmpPath != "" {
			if err := os.RemoveAll(s.TmpPath); err != nil {
				log.Printf("清理: 删除会话 %s 临时目录 %s 失败: %v", s.ID, s.TmpPath, err)
				// 状态已翻转为 expired，tmp 残留由 CleanOrphanTmp 兜底
			}
		}

		cleaned++
	}

	return cleaned, nil
}

// CleanOrphanTmp 清理孤立的临时分片目录
// 扫描 chunkDir 下的子目录，批量查询对应会话；无对应会话或会话非活跃则删除目录。
func (j *CleanupJob) CleanOrphanTmp(ctx context.Context) (int, error) {
	entries, err := os.ReadDir(j.chunkDir)
	if err != nil {
		if os.IsNotExist(err) {
			return 0, nil
		}
		return 0, fmt.Errorf("读取分片目录 %s 失败: %w", j.chunkDir, err)
	}

	// 收集所有合法 UUID 目录名
	dirNames := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() && isValidUUID(entry.Name()) {
			dirNames = append(dirNames, entry.Name())
		}
	}
	if len(dirNames) == 0 {
		return 0, nil
	}

	// 一次性批量查询存在的会话及其状态，避免 N+1
	type sessionStatus struct {
		ID     string `gorm:"column:id"`
		Status model.SessionStatus
	}
	var existing []sessionStatus
	if err := j.db.WithContext(ctx).Table("upload_sessions").
		Where("id IN ?", dirNames).
		Select("id, status").
		Scan(&existing).Error; err != nil {
		return 0, fmt.Errorf("批量查询会话失败: %w", err)
	}
	statusByID := make(map[string]model.SessionStatus, len(existing))
	for _, e := range existing {
		statusByID[e.ID] = e.Status
	}

	cleaned := 0
	for _, dirName := range dirNames {
		status, ok := statusByID[dirName]
		// 无对应会话（孤儿），或会话非活跃 → 删除残留目录
		if !ok || status != model.SessionStatusActive {
			dirPath := filepath.Join(j.chunkDir, dirName)
			if err := os.RemoveAll(dirPath); err != nil {
				log.Printf("清理: 删除目录 %s 失败: %v", dirPath, err)
				continue
			}
			cleaned++
		}
	}

	// errors 保留用于未来 errors.Is 扩展（当前用 map 判定）
	return cleaned, nil
}

// PhysicalDeleteFiles 物理删除已软删超过保留天数的文件
// 顺序：先原子 CAS 占为 deleting 并复核权威引用表为空，再删磁盘文件，成功后再删 DB 行。
// 这样 os.Remove 失败时回退 status=deleted 保留 DB 行待重试；避免删了 DB 行却留下孤儿文件。
// 存在任意权威引用或 ref_count > 0 的文件一律跳过。
func (j *CleanupJob) PhysicalDeleteFiles(ctx context.Context, retentionDays int) (int, error) {
	cutoff := time.Now().AddDate(0, 0, -retentionDays)

	var files []model.File
	err := j.db.WithContext(ctx).
		Where("status = ? AND deleted_at < ? AND ref_count = 0", model.FileStatusDeleted, cutoff).
		Find(&files).Error
	if err != nil {
		return 0, fmt.Errorf("查询待删除文件失败: %w", err)
	}

	if len(files) == 0 {
		return 0, nil
	}

	cleaned := 0
	for _, f := range files {
		// 安全检查：原子 CAS deleted → deleting，同时校验 media_references 零引用
		var refCount int64
		if err := j.db.WithContext(ctx).Model(&model.MediaReference{}).
			Where("file_id = ?", f.ID).Count(&refCount).Error; err == nil && refCount > 0 {
			log.Printf("清理: 跳过文件 %s，权威引用表仍有 %d 处引用", f.ID, refCount)
			continue
		}
		if f.RefCount > 0 {
			log.Printf("清理: 跳过文件 %s，仍有 %d 个引用", f.ID, f.RefCount)
			continue
		}
		claim := j.db.WithContext(ctx).Model(&model.File{}).
			Where("id = ? AND status = ? AND ref_count = 0", f.ID, model.FileStatusDeleted).
			Update("status", model.FileStatusDeleting)
		if claim.Error != nil || claim.RowsAffected == 0 {
			continue
		}

		// 先删磁盘文件；失败则回退 status=deleted，保留 DB 行下次重试
		if f.Path != "" {
			if err := os.Remove(f.Path); err != nil && !os.IsNotExist(err) {
				log.Printf("清理: 删除物理文件 %s 失败，保留 DB 行待重试: %v", f.Path, err)
				_ = j.db.WithContext(ctx).Model(&model.File{}).
					Where("id = ? AND status = ?", f.ID, model.FileStatusDeleting).
					Update("status", model.FileStatusDeleted)
				continue
			}
		}

		// 文件已删（或本不存在），再删 DB 行
		if err := j.db.WithContext(ctx).Unscoped().Delete(&f).Error; err != nil {
			log.Printf("清理: 硬删除文件记录 %s 失败（磁盘文件已删，下次将孤儿清理）: %v", f.ID, err)
			continue
		}

		cleaned++
	}

	return cleaned, nil
}

// CleanExpiredDrawPresets 清理已过期的抽签短链预设快照，防止长期累积占用数据库空间。
func (j *CleanupJob) CleanExpiredDrawPresets(ctx context.Context) (int64, error) {
	res := j.db.WithContext(ctx).
		Where("expires_at <= ?", time.Now().UTC()).
		Delete(&model.DrawPreset{})
	if res.Error != nil {
		return 0, fmt.Errorf("清理过期抽签预设失败: %w", res.Error)
	}
	return res.RowsAffected, nil
}

// chatEventRetention 是聊天事件的保留时长。事件只用于断线重连补发，
// 离开更久的客户端重连时会全量刷新，不依赖它。
const chatEventRetention = 7 * 24 * time.Hour

// CleanExpiredChatEvents 清理超过保留时长的聊天事件；每条消息会为每个成员写一行，不清理会一直增长。
func (j *CleanupJob) CleanExpiredChatEvents(ctx context.Context) (int64, error) {
	res := j.db.WithContext(ctx).
		Where("created_at < ?", time.Now().UTC().Add(-chatEventRetention)).
		Delete(&model.ChatEvent{})
	if res.Error != nil {
		return 0, fmt.Errorf("清理过期聊天事件失败: %w", res.Error)
	}
	return res.RowsAffected, nil
}

// Start 启动后台定时清理任务
// 每 1 小时清理过期会话、孤立临时文件、过期抽签预设和过期聊天事件
// 每 24 小时物理删除已软删超过 7 天的文件
// 通过 ctx 取消时优雅退出
func (j *CleanupJob) Start(ctx context.Context) {
	hourlyTicker := time.NewTicker(1 * time.Hour)
	defer hourlyTicker.Stop()

	dailyTicker := time.NewTicker(24 * time.Hour)
	defer dailyTicker.Stop()

	log.Println("清理任务: 已启动")

	for {
		select {
		case <-ctx.Done():
			log.Println("清理任务: 已停止")
			return

		case <-hourlyTicker.C:
			j.runHourly(ctx)

		case <-dailyTicker.C:
			j.runDaily(ctx)
		}
	}
}

// runHourly 执行每小时清理：过期会话、孤立临时文件、过期抽签预设与聊天事件
func (j *CleanupJob) runHourly(ctx context.Context) {
	sessions, err := j.CleanExpiredSessions(ctx)
	if err != nil {
		log.Printf("清理任务: 清理过期会话出错: %v", err)
	} else {
		log.Printf("清理任务: 清理了 %d 个过期会话", sessions)
	}

	orphans, err := j.CleanOrphanTmp(ctx)
	if err != nil {
		log.Printf("清理任务: 清理孤立临时文件出错: %v", err)
	} else {
		log.Printf("清理任务: 清理了 %d 个孤立临时目录", orphans)
	}

	presets, err := j.CleanExpiredDrawPresets(ctx)
	if err != nil {
		log.Printf("清理任务: 清理过期抽签预设出错: %v", err)
	} else if presets > 0 {
		log.Printf("清理任务: 清理了 %d 条过期抽签预设", presets)
	}

	events, err := j.CleanExpiredChatEvents(ctx)
	if err != nil {
		log.Printf("清理任务: 清理过期聊天事件出错: %v", err)
	} else if events > 0 {
		log.Printf("清理任务: 清理了 %d 条过期聊天事件", events)
	}
}

// runDaily 预留每日正式素材延迟清理入口。
// 当前阶段（#354）仅维护引用登记与孤儿预览，不启用定时永久删除（待 #355 默认关闭策略接管）。
func (j *CleanupJob) runDaily(_ context.Context) {
	log.Println("清理任务: 自动永久删除策略未启用，跳过每日物理文件清理")
}

// isValidUUID 检查字符串是否为标准 UUID 格式
func isValidUUID(s string) bool {
	if len(s) != 36 {
		return false
	}
	for i, r := range s {
		if i == 8 || i == 13 || i == 18 || i == 23 {
			if r != '-' {
				return false
			}
			continue
		}
		if (r < '0' || r > '9') && (r < 'a' || r > 'f') && (r < 'A' || r > 'F') {
			return false
		}
	}
	return true
}

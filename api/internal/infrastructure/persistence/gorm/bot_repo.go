package gorm

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// BotRepository 自动账号的 GORM 仓储实现。
type BotRepository struct {
	db *gorm.DB
}

// NewBotRepository 构造自动账号仓储。
func NewBotRepository(db *gorm.DB) *BotRepository {
	return &BotRepository{db: db}
}

// FindByID 按 bot ID 查找。
func (r *BotRepository) FindByID(ctx context.Context, id domainshared.ID) (*domainchat.Bot, error) {
	var po model.ChatBot
	err := r.db.WithContext(ctx).Where("id = ?", id.UUID()).Take(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainchat.ErrBotNotFound
	}
	if err != nil {
		return nil, err
	}
	return toBotDomain(po), nil
}

// FindByUserID 按虚拟用户 ID 反查 bot。
func (r *BotRepository) FindByUserID(ctx context.Context, userID domainshared.ID) (*domainchat.Bot, error) {
	var po model.ChatBot
	err := r.db.WithContext(ctx).Where("user_id = ?", userID.UUID()).Take(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainchat.ErrBotNotFound
	}
	if err != nil {
		return nil, err
	}
	return toBotDomain(po), nil
}

// ListByUserIDs 批量反查虚拟用户 ID 对应的 bot，非 bot 成员自然缺席。
func (r *BotRepository) ListByUserIDs(ctx context.Context, userIDs []domainshared.ID) ([]*domainchat.Bot, error) {
	if len(userIDs) == 0 {
		return nil, nil
	}
	poUUIDs := make([]uuid.UUID, 0, len(userIDs))
	for _, id := range userIDs {
		poUUIDs = append(poUUIDs, id.UUID())
	}
	var rows []model.ChatBot
	if err := r.db.WithContext(ctx).Where("user_id IN ?", poUUIDs).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]*domainchat.Bot, 0, len(rows))
	for _, row := range rows {
		out = append(out, toBotDomain(row))
	}
	return out, nil
}

// Save 以 id 为冲突键 upsert，created_at 保持首次写入的值。
func (r *BotRepository) Save(ctx context.Context, bot *domainchat.Bot) error {
	cols := []string{"user_id", "name", "description", "avatar_id", "enabled", "show_thinking", "thinking_default_expanded", "updated_at"}
	return r.db.WithContext(ctx).Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "id"}},
		DoUpdates: clause.AssignmentColumns(cols),
	}).Create(toBotPO(bot)).Error
}

// Delete 删除 bot 记录；关联虚拟用户由调用方处理。
func (r *BotRepository) Delete(ctx context.Context, id domainshared.ID) error {
	result := r.db.WithContext(ctx).Where("id = ?", id.UUID()).Delete(&model.ChatBot{})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return domainchat.ErrBotNotFound
	}
	return nil
}

func toBotPO(b *domainchat.Bot) *model.ChatBot {
	po := &model.ChatBot{
		ID:                      b.ID().UUID(),
		UserID:                  b.UserID().UUID(),
		Name:                    b.Name(),
		Description:             b.Description(),
		Enabled:                 b.IsEnabled(),
		ShowThinking:            b.ShowThinking(),
		ThinkingDefaultExpanded: b.ThinkingDefaultExpanded(),
		CreatedAt:               b.CreatedAt,
		UpdatedAt:               b.UpdatedAt,
	}
	if b.AvatarID() != nil {
		avatar := b.AvatarID().UUID()
		po.AvatarID = &avatar
	}
	return po
}

func toBotDomain(po model.ChatBot) *domainchat.Bot {
	var avatarID *domainshared.ID
	if po.AvatarID != nil {
		id := domainshared.IDFromUUID(*po.AvatarID)
		avatarID = &id
	}
	return domainchat.ReconstructBot(
		domainshared.IDFromUUID(po.ID), domainshared.IDFromUUID(po.UserID),
		po.Name, po.Description, avatarID, po.Enabled, po.ShowThinking, po.ThinkingDefaultExpanded, po.CreatedAt, po.UpdatedAt,
	)
}

// 编译期断言：BotRepository 实现领域端口
var _ domainchat.BotRepository = (*BotRepository)(nil)

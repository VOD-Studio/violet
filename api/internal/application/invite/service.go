// Package invite 编排注册邀请链接：后台生成、查看、撤销，注册时校验与核销。
package invite

import (
	"context"
	"crypto/rand"
	"strings"
	"time"

	appshared "violet-api/internal/application/shared"
	domaininvite "violet-api/internal/domain/invite"
	domainsettings "violet-api/internal/domain/settings"
	"violet-api/internal/domain/shared"
	"violet-api/internal/domain/user"
	"violet-api/internal/middleware"
)

// SettingsReader 读取「仅限邀请注册」开关。
type SettingsReader interface {
	GetAll(ctx context.Context) (domainsettings.SiteSettings, error)
}

// Service 邀请链接用例。
type Service struct {
	repo     domaininvite.Repository
	settings SettingsReader
	bus      appshared.EventBus
	now      func() time.Time
}

func NewService(repo domaininvite.Repository, settings SettingsReader, bus appshared.EventBus) *Service {
	return &Service{repo: repo, settings: settings, bus: bus, now: time.Now}
}

// RedemptionDTO 通过某个邀请注册的账号。
type RedemptionDTO struct {
	UserID    string `json:"user_id"`
	Username  string `json:"username"`
	CreatedAt string `json:"created_at"`
}

// InviteDTO 后台列表里的邀请链接；令牌只在生成时返回一次。
type InviteDTO struct {
	ID          string          `json:"id"`
	Role        string          `json:"role"`
	MaxUses     *int            `json:"max_uses"`
	UsedCount   int             `json:"used_count"`
	ExpiresAt   string          `json:"expires_at"`
	RevokedAt   *string         `json:"revoked_at"`
	Status      string          `json:"status"`
	Note        string          `json:"note"`
	CreatedAt   string          `json:"created_at"`
	Redemptions []RedemptionDTO `json:"redemptions"`
}

// CreatedDTO 新生成的邀请与它的一次性令牌。
type CreatedDTO struct {
	InviteDTO
	Token string `json:"token"`
}

// PreviewDTO 注册页校验邀请链接的结果，不暴露次数与备注。
type PreviewDTO struct {
	Valid     bool   `json:"valid"`
	Reason    string `json:"reason,omitempty"`
	Role      string `json:"role,omitempty"`
	ExpiresAt string `json:"expires_at,omitempty"`
}

// CreateInput 生成邀请的参数；ExpiresInDays 为 0 时默认 7 天。
type CreateInput struct {
	Role          string
	MaxUses       *int
	ExpiresInDays int
	Note          string
}

func tokenHash(token string) string { return appshared.SHA256Hash(strings.TrimSpace(token)) }

func (s *Service) toDTO(inv *domaininvite.Invite, redemptions []domaininvite.Redemption) InviteDTO {
	dto := InviteDTO{
		ID: inv.ID.String(), Role: string(inv.Role), MaxUses: inv.MaxUses, UsedCount: inv.UsedCount,
		ExpiresAt: inv.ExpiresAt.UTC().Format(time.RFC3339), Status: string(inv.StatusAt(s.now())),
		Note: inv.Note, CreatedAt: inv.CreatedAt.UTC().Format(time.RFC3339), Redemptions: []RedemptionDTO{},
	}
	if inv.RevokedAt != nil {
		at := inv.RevokedAt.UTC().Format(time.RFC3339)
		dto.RevokedAt = &at
	}
	for _, r := range redemptions {
		dto.Redemptions = append(dto.Redemptions, RedemptionDTO{
			UserID: r.UserID.String(), Username: r.Username, CreatedAt: r.CreatedAt.UTC().Format(time.RFC3339),
		})
	}
	return dto
}

// Create 生成邀请链接。
func (s *Service) Create(ctx context.Context, in CreateInput) (CreatedDTO, error) {
	operator, err := shared.ParseID(middleware.GetUserID(ctx))
	if err != nil {
		return CreatedDTO{}, shared.Unauthorized("请先登录")
	}
	if in.ExpiresInDays < 0 {
		return CreatedDTO{}, shared.BadRequest("有效期需在 1 小时到 90 天之间")
	}
	inv, err := domaininvite.New(domaininvite.NewInput{
		Role: user.Role(in.Role), MaxUses: in.MaxUses, ExpiresIn: time.Duration(in.ExpiresInDays) * 24 * time.Hour,
		Note: strings.TrimSpace(in.Note), CreatedBy: operator,
	}, s.now())
	if err != nil {
		return CreatedDTO{}, err
	}
	token := rand.Text()
	if err := s.repo.Create(ctx, inv, tokenHash(token)); err != nil {
		return CreatedDTO{}, err
	}
	s.publish(ctx, domaininvite.NewInviteCreated(inv))
	return CreatedDTO{InviteDTO: s.toDTO(inv, nil), Token: token}, nil
}

// List 后台邀请列表，附每个邀请注册的账号。
func (s *Service) List(ctx context.Context, q shared.PageQuery) (shared.PageResult[InviteDTO], error) {
	page, err := s.repo.List(ctx, q)
	if err != nil {
		return shared.PageResult[InviteDTO]{}, err
	}
	ids := make([]shared.ID, len(page.Items))
	for i, inv := range page.Items {
		ids[i] = inv.ID
	}
	redemptions, err := s.repo.Redemptions(ctx, ids)
	if err != nil {
		return shared.PageResult[InviteDTO]{}, err
	}
	items := make([]InviteDTO, len(page.Items))
	for i, inv := range page.Items {
		items[i] = s.toDTO(inv, redemptions[inv.ID.String()])
	}
	return shared.PageResult[InviteDTO]{Items: items, Total: page.Total, Page: page.Page, Limit: page.Limit}, nil
}

// Revoke 撤销邀请链接；已撤销时幂等。
func (s *Service) Revoke(ctx context.Context, rawID string) error {
	id, err := shared.ParseID(rawID)
	if err != nil {
		return shared.BadRequest("非法的邀请 ID")
	}
	if _, err := s.repo.FindByID(ctx, id); err != nil {
		return err
	}
	changed, err := s.repo.Revoke(ctx, id, s.now())
	if err != nil || !changed {
		return err
	}
	s.publish(ctx, domaininvite.NewInviteRevoked(id))
	return nil
}

// Preview 注册页打开邀请链接时校验，给出不能用的原因。
func (s *Service) Preview(ctx context.Context, token string) (PreviewDTO, error) {
	inv, err := s.find(ctx, token)
	if err == nil {
		err = inv.RedeemError(s.now())
	}
	if err != nil {
		if de := shared.AsDomainError(err); de != nil && de.Code == shared.CodeBadRequest {
			return PreviewDTO{Valid: false, Reason: de.Message}, nil
		}
		return PreviewDTO{}, err
	}
	return PreviewDTO{Valid: true, Role: string(inv.Role), ExpiresAt: inv.ExpiresAt.UTC().Format(time.RFC3339)}, nil
}

func (s *Service) find(ctx context.Context, token string) (*domaininvite.Invite, error) {
	if strings.TrimSpace(token) == "" {
		return nil, domaininvite.ErrInvalid
	}
	return s.repo.FindByTokenHash(ctx, tokenHash(token))
}

// InviteOnly 站点是否仅限邀请注册。
func (s *Service) InviteOnly(ctx context.Context) (bool, error) {
	settings, err := s.settings.GetAll(ctx)
	if err != nil {
		return false, err
	}
	return settings.RegistrationInviteOnly, nil
}

// Admit 注册入口的统一校验：带了令牌就必须可用；没带且站点仅限邀请时拒绝。
// 返回 nil 表示无需核销（开放注册且没带令牌）。
func (s *Service) Admit(ctx context.Context, token string) (*shared.ID, error) {
	if strings.TrimSpace(token) == "" {
		only, err := s.InviteOnly(ctx)
		if err != nil {
			return nil, err
		}
		if only {
			return nil, domaininvite.ErrInviteRequired
		}
		return nil, nil
	}
	inv, err := s.find(ctx, token)
	if err != nil {
		return nil, err
	}
	if err := inv.RedeemError(s.now()); err != nil {
		return nil, err
	}
	return &inv.ID, nil
}

// Redeem 新账号建成后核销邀请，返回应授予的角色。
func (s *Service) Redeem(ctx context.Context, inviteID, userID shared.ID) (user.Role, error) {
	inv, created, err := s.repo.Redeem(ctx, inviteID, userID, s.now())
	if err != nil {
		return "", err
	}
	// 同一账号重试核销不算新的一次使用，不重复写审计。
	if created {
		s.publish(ctx, domaininvite.NewInviteRedeemed(inv, userID))
	}
	return inv.Role, nil
}

// Release 撤回某账号的核销（第三方首次登录建号后续步骤失败时回滚），让同一邀请可以重试。
// 真正撤回了一次时记一条审计，与此前的「通过邀请链接注册」对应，审计里不会只剩一次成功核销。
func (s *Service) Release(ctx context.Context, inviteID, userID shared.ID) error {
	released, err := s.repo.Release(ctx, inviteID, userID)
	if err != nil {
		return err
	}
	if released {
		s.publish(ctx, domaininvite.NewInviteRedemptionReleased(inviteID, userID))
	}
	return nil
}

// ReleaseByUser 撤回某账号名下的核销，用于待验证注册改为不带邀请后清掉此前已用掉的那次。
func (s *Service) ReleaseByUser(ctx context.Context, userID shared.ID) error {
	inv, err := s.repo.ReleaseByUser(ctx, userID)
	if err != nil {
		return err
	}
	if inv != nil {
		s.publish(ctx, domaininvite.NewInviteRedemptionReleased(inv.ID, userID))
	}
	return nil
}

func (s *Service) publish(ctx context.Context, ev shared.DomainEvent) {
	if s.bus != nil {
		_ = s.bus.Publish(ctx, []shared.DomainEvent{ev})
	}
}

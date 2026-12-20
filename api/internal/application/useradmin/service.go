// Package useradmin 提供用户管理的应用用例。
package useradmin

import (
	"context"
	"strings"
	"time"

	"github.com/rs/zerolog/log"

	appshared "violet-api/internal/application/shared"
	domainapitoken "violet-api/internal/domain/api_token"
	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	domainuser "violet-api/internal/domain/user"
	domainuseradmin "violet-api/internal/domain/useradmin"
)

// ListFilter 用户列表筛选条件（别名 domain 类型）
type ListFilter = domainuseradmin.ListFilter

// PasswordHasher 密码哈希端口（Hash 返回 user.PasswordHash）
type PasswordHasher interface {
	Hash(password string) (domainuser.PasswordHash, error)
}

// Service 用户管理用例服务
type Service struct {
	store    domainuseradmin.AdminUserStore
	hasher   PasswordHasher
	bus      appshared.EventBus
	sessions appshared.SessionStore
	// patRepo 账号注销时批量吊销 PAT；nil 时跳过（测试桩）
	patRepo domainapitoken.TokenRepository
	// merger 账号合并执行器（30+ 表迁移）；nil 时 MergeUsers 拒绝
	merger domainuseradmin.UserMerger
	// mediaRefs 权威素材引用同步器，注销/恢复时更新用户头像与封面的保护语义。
	mediaRefs domainupload.ReferenceSyncer
}

func NewService(store domainuseradmin.AdminUserStore, hasher PasswordHasher, bus appshared.EventBus, sessions appshared.SessionStore, patRepo domainapitoken.TokenRepository) *Service {
	return &Service{store: store, hasher: hasher, bus: bus, sessions: sessions, patRepo: patRepo}
}

// WithMediaRefs 注入权威素材引用同步器。
func (s *Service) WithMediaRefs(syncer domainupload.ReferenceSyncer) *Service {
	s.mediaRefs = syncer
	return s
}

func (s *Service) syncUserRefs(ctx context.Context, u *domainuser.User, derefReason string) {
	if s.mediaRefs == nil || u == nil {
		return
	}
	botSuffix := "@" + domainuser.BotUserEmailDomain
	if strings.HasPrefix(u.Email().String(), "bot+") && strings.HasSuffix(u.Email().String(), botSuffix) {
		return
	}
	prot := domainupload.RefProtectionActive
	title := u.DisplayName().String()
	if title == "" {
		title = u.Username().String()
	}
	if u.IsDeleted() {
		prot = domainupload.RefProtectionHistory
		title += "（已注销）"
	}
	if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerUser,
		OwnerID:    u.GetID().String(),
		Field:      "avatar_url",
		Protection: prot,
		OwnerTitle: title,
		OwnerHref:  "/admin/users",
	}, domainupload.ReferenceTarget{URLs: []string{u.AvatarURL()}}, derefReason); err != nil {
		log.Warn().Err(err).Stringer("user_id", u.GetID()).Msg("同步用户头像素材引用失败")
	}
	if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerUser,
		OwnerID:    u.GetID().String(),
		Field:      "cover_url",
		Protection: prot,
		OwnerTitle: title,
		OwnerHref:  "/admin/users",
	}, domainupload.ReferenceTarget{URLs: []string{u.CoverURL()}}, derefReason); err != nil {
		log.Warn().Err(err).Stringer("user_id", u.GetID()).Msg("同步用户封面素材引用失败")
	}
}

// SetMerger 注入合并执行器（与 NewService 分离：merger 与 store 同源装配）。
func (s *Service) SetMerger(m domainuseradmin.UserMerger) { s.merger = m }

// revokeSessions 吊销指定用户的全部 session（角色/状态变更后强制重登）。
// 吊销失败仅记录日志不阻断主流程：DB 已更新成功，session 吊销为尽力而为的安全增强。
func (s *Service) revokeSessions(ctx context.Context, userIDs ...string) {
	if s.sessions == nil {
		return
	}
	for _, uid := range userIDs {
		if err := s.sessions.DeleteByUser(ctx, uid); err != nil {
			log.Warn().Err(err).Str("user_id", uid).Msg("吊销用户 session 失败")
		}
	}
}

// idStrings 将 ID 切片转为字符串切片（批量吊销 session 用）
func idStrings(ids []shared.ID) []string {
	out := make([]string, len(ids))
	for i, id := range ids {
		out[i] = id.String()
	}
	return out
}

// UserDTO 用户读模型（管理后台）
type UserDTO struct {
	ID                  string `json:"id"`
	Username            string `json:"username"`
	DisplayName         string `json:"display_name"`
	Email               string `json:"email"`
	Role                string `json:"role"`
	IsRoot              bool   `json:"is_root"`
	EmailVerified       bool   `json:"email_verified"`
	IsActive            bool   `json:"is_active"`
	// IsDeleted 是否已注销（软删除），后台「已注销」筛选视图用
	IsDeleted bool `json:"is_deleted"`
	Bio                 string `json:"bio"`
	AvatarURL           string `json:"avatar_url"`
	CreatedAt           string `json:"created_at"`
	// LoginMethods 账号当前能用来登录的方式：password（设置了密码）、github、google（已绑定），按此顺序；
	// 只在后台用户接口返回，不含第三方账号 ID。
	LoginMethods []string `json:"login_methods"`
}

// loginMethods 由密码哈希与第三方绑定推出可用的登录方式；OAuth 建号时密码哈希为空。
func loginMethods(u *domainuser.User) []string {
	methods := make([]string, 0, 3)
	if u.PasswordHash().String() != "" {
		methods = append(methods, "password")
	}
	if u.GithubID() != nil {
		methods = append(methods, "github")
	}
	if u.GoogleID() != nil {
		methods = append(methods, "google")
	}
	return methods
}

// List 用户列表（分页 + 筛选）
func (s *Service) List(ctx context.Context, filter ListFilter, q shared.PageQuery) (shared.PageResult[UserDTO], error) {
	result, err := s.store.FindPage(ctx, filter, q)
	if err != nil {
		return shared.PageResult[UserDTO]{}, err
	}
	dtos := make([]UserDTO, 0, len(result.Items))
	for i := range result.Items {
		dtos = append(dtos, toDTO(&result.Items[i]))
	}
	return shared.NewPageResult(shared.PageQuery{Page: result.Page, Limit: result.Limit}, dtos, result.Total), nil
}

// GetDetail 用户详情
func (s *Service) GetDetail(ctx context.Context, id string) (UserDTO, error) {
	uid, err := shared.ParseID(id)
	if err != nil {
		return UserDTO{}, err
	}
	u, err := s.store.FindByID(ctx, uid)
	if err != nil {
		return UserDTO{}, err
	}
	return toDTO(u), nil
}

// CreateInput 创建用户入参
type CreateInput struct {
	Username    string
	DisplayName string
	Email     string
	Password  string
	Role      string
	IsActive  bool
	IPAddress string
	UserAgent string
}

// Create 创建用户
//
// 安全守卫：授予 superadmin 角色需操作者是内置超管（持有 user:assign-superadmin 语义）。
// 被委派超管不能授权第三人，授权链不可传递。
func (s *Service) Create(ctx context.Context, in CreateInput, operatorID, operatorRole string, operatorIsRoot bool) (UserDTO, error) {
	email, err := domainuser.ParseEmail(in.Email)
	if err != nil {
		return UserDTO{}, err
	}
	username, err := domainuser.ParseUsername(in.Username)
	if err != nil {
		return UserDTO{}, err
	}
	// 守卫：只有内置超管才能创建 superadmin 用户（被委派超管不可，授权链不可传递）
	if domainuser.Role(in.Role).IsSuperAdmin() && !operatorIsRoot {
		return UserDTO{}, shared.Forbidden("仅内置超级管理员可授予超级管理员角色")
	}
	hash, err := s.hasher.Hash(in.Password)
	if err != nil {
		return UserDTO{}, shared.Internal("密码哈希失败", err)
	}
	u := domainuser.NewUser(shared.NewID(), email, username, hash)
	u.VerifyEmail()
	// 显示名（可选，空则回退 username）
	displayName, err := domainuser.ParseDisplayName(in.DisplayName)
	if err != nil {
		return UserDTO{}, err
	}
	if !displayName.IsEmpty() {
		u.UpdateDisplayName(displayName)
	}
	if err := u.ChangeRole(domainuser.Role(in.Role)); err != nil {
		return UserDTO{}, err
	}
	if in.IsActive {
		u.Activate()
	}
	if err := s.store.Save(ctx, u); err != nil {
		return UserDTO{}, err
	}
	// 发布聚合根事件（UserRegistered + RoleChanged + StatusChanged，审计订阅者消费）
	s.publishEvents(ctx, u)
	return toDTO(u), nil
}

// UpdateInput 更新用户入参
type UpdateInput struct {
	ID          string
	Username    *string
	Email       *string
	Password    *string
	Role        *string
	IsActive    *bool
	DisplayName *string
	IPAddress   string
	UserAgent   string
}

// Update 更新用户
//
// 安全守卫：
//   - 不可修改内置超级管理员的角色/状态（仅可改其基础信息如密码/头像）
//   - 被委派超管可被内置超管降级/禁用；被委派超管不可处置其他超管
//   - 不可修改自己的角色（防止自升降）
//   - 授予 superadmin 角色需操作者是内置超管（授权链不可传递）
//   - username 变更需持久化（修复此前 _ = un 丢弃导致用户名不更新的 bug）
func (s *Service) Update(ctx context.Context, in UpdateInput, operatorID, operatorRole string, operatorIsRoot bool) (UserDTO, error) {
	uid, err := shared.ParseID(in.ID)
	if err != nil {
		return UserDTO{}, err
	}
	u, err := s.store.FindByID(ctx, uid)
	if err != nil {
		return UserDTO{}, err
	}
	// 操作者是否在操作自己
	isSelf := u.GetID().String() == operatorID
	// 角色变更守卫
	if in.Role != nil {
		if u.IsRoot() {
			// 不可改内置超管角色
			return UserDTO{}, shared.Forbidden("不可修改内置超级管理员的角色")
		}
		// 被委派超管只能由内置超管改角色
		if u.IsSuperAdmin() && !operatorIsRoot {
			return UserDTO{}, shared.Forbidden("仅内置超级管理员可修改其他超管的角色")
		}
		if isSelf {
			return UserDTO{}, shared.Forbidden("不可修改自己的角色")
		}
		// 授予 superadmin 需操作者是内置超管（授权链不可传递）
		if domainuser.Role(*in.Role).IsSuperAdmin() && !operatorIsRoot {
			return UserDTO{}, shared.Forbidden("仅内置超级管理员可授予超级管理员角色")
		}
	}
	// 状态变更守卫：不可禁用内置超管；被委派超管仅内置超管可禁用；不可禁用自己
	if in.IsActive != nil && !*in.IsActive {
		if u.IsRoot() {
			return UserDTO{}, shared.Forbidden("不可禁用内置超级管理员")
		}
		if u.IsSuperAdmin() && !operatorIsRoot {
			return UserDTO{}, shared.Forbidden("仅内置超级管理员可禁用其他超管")
		}
		if isSelf {
			return UserDTO{}, shared.Forbidden("不可禁用自己的账户")
		}
	}

	// 应用变更
	// 邮箱变更（管理员互信操作）：查重排除自身后变更，保持 emailVerified 不变。
	if in.Email != nil && strings.TrimSpace(*in.Email) != u.Email().String() {
		email, err := domainuser.ParseEmail(*in.Email)
		if err != nil {
			return UserDTO{}, err
		}
		exists, err := s.store.ExistsByEmail(ctx, email)
		if err != nil {
			return UserDTO{}, err
		}
		if exists {
			return UserDTO{}, domainuser.ErrEmailExists
		}
		u.ChangeEmail(email)
	}
	if in.Username != nil {
		un, err := domainuser.ParseUsername(*in.Username)
		if err != nil {
			return UserDTO{}, err
		}
		u.ChangeUsername(un) // 实际持久化 username（修复此前丢弃 bug）
	}
	if in.Password != nil && *in.Password != "" {
		hash, err := s.hasher.Hash(*in.Password)
		if err != nil {
			return UserDTO{}, shared.Internal("密码哈希失败", err)
		}
		u.ChangePassword(hash)
	}
	if in.Role != nil {
		if err := u.ChangeRole(domainuser.Role(*in.Role)); err != nil {
			return UserDTO{}, err
		}
	}
	if in.IsActive != nil {
		if *in.IsActive {
			u.Activate()
		} else {
			u.Deactivate()
		}
	}
	// 显示名变更（允许重复，无需查重）
	if in.DisplayName != nil {
		displayName, err := domainuser.ParseDisplayName(*in.DisplayName)
		if err != nil {
			return UserDTO{}, err
		}
		u.UpdateDisplayName(displayName)
	}
	if err := s.store.Save(ctx, u); err != nil {
		return UserDTO{}, err
	}
	s.publishEvents(ctx, u)
	return toDTO(u), nil
}

// Delete 删除用户
//
// 安全守卫：不可删除内置超级管理员；被委派超管仅内置超管可删；不可删除自己。
// 即内置超管可删除任何人（除自己和其它内置超管）。
func (s *Service) Delete(ctx context.Context, id, operatorID, operatorRole string, operatorIsRoot bool, ip, ua string) error {
	uid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	u, err := s.store.FindByID(ctx, uid)
	if err != nil {
		return err
	}
	if u.IsRoot() {
		return shared.Forbidden("不可删除内置超级管理员")
	}
	// 被委派超管仅内置超管可删
	if u.IsSuperAdmin() && !operatorIsRoot {
		return shared.Forbidden("仅内置超级管理员可删除其他超管")
	}
	if u.GetID().String() == operatorID {
		return shared.Forbidden("不可删除自己")
	}
	// 软删除（注销）：置 deleted_at 保留行（历史内容作者占位展示），
	// 身份列原值保留但部分唯一索引已释放（可被新用户注册占用）。
	u.Delete(time.Now())
	if err := s.store.Save(ctx, u); err != nil {
		return err
	}
	s.syncUserRefs(ctx, u, "账号注销")
	// 注销即失去全部登录凭证：session 与 PAT 同步吊销，
	// 否则 TTL 内残留登录态仍通过鉴权（session 中间件不反查用户）产生孤儿数据。
	s.revokeSessions(ctx, uid.String())
	if s.patRepo != nil {
		if err := s.patRepo.DeleteByUser(ctx, uid.String()); err != nil {
			log.Warn().Err(err).Str("user_id", uid.String()).Msg("注销时批量吊销 PAT 失败")
		}
	}
	if err := s.bus.Publish(ctx, u.PullEvents()); err != nil {
		log.Warn().Err(err).Msg("发布用户注销事件失败")
	}
	return nil
}

// Restore 恢复注销账号。
//
// 前置校验身份占用：email/username/google_id/github_id 任一被活跃用户持有 → 409
// （注销后身份已释放，可能已被新用户占用，冲突信息列出字段名由管理员处置）。
func (s *Service) Restore(ctx context.Context, id, operatorID, operatorRole string, operatorIsRoot bool, ip, ua string) (UserDTO, error) {
	uid, err := shared.ParseID(id)
	if err != nil {
		return UserDTO{}, err
	}
	u, err := s.store.FindByID(ctx, uid)
	if err != nil {
		return UserDTO{}, err
	}
	if u.IsRoot() {
		return UserDTO{}, shared.Forbidden("不可操作内置超级管理员")
	}
	if !u.IsDeleted() {
		return UserDTO{}, shared.BadRequest("该账号未处于注销状态")
	}

	conflicts, err := s.identityConflicts(ctx, u)
	if err != nil {
		return UserDTO{}, err
	}
	if len(conflicts) > 0 {
		return UserDTO{}, shared.NewError(string(shared.CodeConflict),
			"恢复失败，以下身份已被其他账号占用："+strings.Join(conflicts, "、"))
	}

	u.Restore()
	if err := s.store.Save(ctx, u); err != nil {
		return UserDTO{}, err
	}
	s.syncUserRefs(ctx, u, "账号恢复")
	if err := s.bus.Publish(ctx, u.PullEvents()); err != nil {
		log.Warn().Err(err).Msg("发布用户恢复事件失败")
	}
	return toDTO(u), nil
}

// identityConflicts 检查账号四项身份在活跃用户中的占用，返回冲突字段中文名。
// username/provider id 的占用检查由 AdminUserStore 的 Exists* 端口提供（排除已注销）。
// 任一检查的存储错误直接上抛：身份预检不可靠时不得继续恢复（否则落库撞唯一索引报 500）。
func (s *Service) identityConflicts(ctx context.Context, u *domainuser.User) ([]string, error) {
	var conflicts []string
	if exists, err := s.store.ExistsByEmail(ctx, u.Email()); err != nil {
		return nil, err
	} else if exists {
		conflicts = append(conflicts, "邮箱")
	}
	if exists, err := s.store.ExistsByUsername(ctx, u.Username()); err != nil {
		return nil, err
	} else if exists {
		conflicts = append(conflicts, "用户名")
	}
	if u.GoogleID() != nil {
		if exists, err := s.store.ExistsByGoogleID(ctx, *u.GoogleID()); err != nil {
			return nil, err
		} else if exists {
			conflicts = append(conflicts, "Google 身份")
		}
	}
	if u.GithubID() != nil {
		if exists, err := s.store.ExistsByGithubID(ctx, *u.GithubID()); err != nil {
			return nil, err
		} else if exists {
			conflicts = append(conflicts, "GitHub 身份")
		}
	}
	return conflicts, nil
}

// UpdateUserRole 修改单个用户角色
//
// 安全守卫：不可改内置超管角色；被委派超管仅内置超管可改；不可改自己角色；
// 授予 superadmin 需操作者是内置超管（授权链不可传递）。
func (s *Service) UpdateUserRole(ctx context.Context, id, role, operatorID, operatorRole string, operatorIsRoot bool, ip, ua string) error {
	uid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	u, err := s.store.FindByID(ctx, uid)
	if err != nil {
		return err
	}
	if u.IsRoot() {
		return shared.Forbidden("不可修改内置超级管理员的角色")
	}
	if u.IsSuperAdmin() && !operatorIsRoot {
		return shared.Forbidden("仅内置超级管理员可修改其他超管的角色")
	}
	if u.GetID().String() == operatorID {
		return shared.Forbidden("不可修改自己的角色")
	}
	if domainuser.Role(role).IsSuperAdmin() && !operatorIsRoot {
		return shared.Forbidden("仅内置超级管理员可授予超级管理员角色")
	}
	if err := u.ChangeRole(domainuser.Role(role)); err != nil {
		return err
	}
	if err := s.store.Save(ctx, u); err != nil {
		return err
	}
	s.publishEvents(ctx, u)
	// 角色变更后吊销目标用户全部 session，强制重登以即时生效新角色（session 缓存了旧 role）
	s.revokeSessions(ctx, uid.String())
	return nil
}

// RevokeAllSessions 让用户在所有设备上退出登录，账号本身不变。
//
// 安全守卫与禁用一致：不可对内置超管操作；被委派超管仅内置超管可操作；不能对自己操作（自己退出走登出）。
func (s *Service) RevokeAllSessions(ctx context.Context, id, operatorID string, operatorIsRoot bool) error {
	uid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	u, err := s.store.FindByID(ctx, uid)
	if err != nil {
		return err
	}
	if u.IsRoot() {
		return shared.Forbidden("不可让内置超级管理员退出登录")
	}
	if u.IsSuperAdmin() && !operatorIsRoot {
		return shared.Forbidden("仅内置超级管理员可让其他超管退出登录")
	}
	if u.GetID().String() == operatorID {
		return shared.Forbidden("请在自己的账号里退出登录")
	}
	if s.sessions == nil {
		return shared.Internal("会话存储未配置", nil)
	}
	if err := s.sessions.DeleteByUser(ctx, uid.String()); err != nil {
		return shared.Internal("退出登录失败", err)
	}
	return nil
}

// UpdateUserStatus 修改单个用户状态
//
// 安全守卫：不可禁用内置超管；被委派超管仅内置超管可禁用；不可禁用自己（启用不受限）。
func (s *Service) UpdateUserStatus(ctx context.Context, id string, isActive bool, operatorID, operatorRole string, operatorIsRoot bool, ip, ua string) error {
	uid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	u, err := s.store.FindByID(ctx, uid)
	if err != nil {
		return err
	}
	if !isActive {
		if u.IsRoot() {
			return shared.Forbidden("不可禁用内置超级管理员")
		}
		if u.IsSuperAdmin() && !operatorIsRoot {
			return shared.Forbidden("仅内置超级管理员可禁用其他超管")
		}
		if u.GetID().String() == operatorID {
			return shared.Forbidden("不可禁用自己的账户")
		}
	}
	if isActive {
		u.Activate()
	} else {
		u.Deactivate()
	}
	if err := s.store.Save(ctx, u); err != nil {
		return err
	}
	s.publishEvents(ctx, u)
	// 禁用后吊销 session，防止被禁用用户凭旧 session 继续操作；启用不吊销，用户重登即可
	if !isActive {
		s.revokeSessions(ctx, uid.String())
	}
	return nil
}

// BatchUpdateStatus 批量启用/禁用
//
// 安全守卫：禁用场景下，目标含内置超管/被委派超管（操作者非内置超管时）/操作者自己时拒绝。
func (s *Service) BatchUpdateStatus(ctx context.Context, idStrs []string, isActive bool, operatorID, operatorRole string, operatorIsRoot bool, ip, ua string) (int64, error) {
	ids, err := parseIDs(idStrs)
	if err != nil {
		return 0, err
	}
	if !isActive {
		// 禁用场景需校验目标不含内置超管/被委派超管（操作者非内置超管时）/自己
		users, err := s.store.FindByIDs(ctx, ids)
		if err != nil {
			return 0, err
		}
		for _, u := range users {
			if u.IsRoot() {
				return 0, shared.Forbidden("选中的用户中包含内置超级管理员，不可批量禁用")
			}
			if u.IsSuperAdmin() && !operatorIsRoot {
				return 0, shared.Forbidden("选中的用户中包含超级管理员，仅内置超管可批量禁用")
			}
			if u.GetID().String() == operatorID {
				return 0, shared.Forbidden("选中的用户中包含自己，不可批量禁用")
			}
		}
	}
	affected, err := s.store.BatchUpdateStatus(ctx, ids, isActive)
	if err != nil {
		return 0, err
	}
	log.Info().Int64("affected", affected).Bool("is_active", isActive).Msg("批量更新用户状态")
	s.publishBatchStatus(ctx, affected, isActive)
	// 禁用后吊销全部目标用户 session，防止被禁用用户凭旧 session 继续操作
	if !isActive {
		s.revokeSessions(ctx, idStrings(ids)...)
	}
	return affected, nil
}

// BatchUpdateRole 批量修改角色
//
// 安全守卫：授予 superadmin 需操作者是内置超管（授权链不可传递）；
// 目标含内置超管时拒绝（不可改内置超管角色）；被委派超管仅内置超管可改；
// 目标含操作者自己时拒绝（不可改自己角色）。
func (s *Service) BatchUpdateRole(ctx context.Context, idStrs []string, role, operatorID, operatorRole string, operatorIsRoot bool, ip, ua string) (int64, error) {
	ids, err := parseIDs(idStrs)
	if err != nil {
		return 0, err
	}
	// 授予 superadmin 需操作者是内置超管（授权链不可传递）
	if domainuser.Role(role).IsSuperAdmin() && !operatorIsRoot {
		return 0, shared.Forbidden("仅内置超级管理员可授予超级管理员角色")
	}
	users, err := s.store.FindByIDs(ctx, ids)
	if err != nil {
		return 0, err
	}
	for _, u := range users {
		if u.IsRoot() {
			return 0, shared.Forbidden("选中的用户中包含内置超级管理员，不可批量修改其角色")
		}
		if u.IsSuperAdmin() && !operatorIsRoot {
			return 0, shared.Forbidden("选中的用户中包含超级管理员，仅内置超管可批量修改其角色")
		}
		if u.GetID().String() == operatorID {
			return 0, shared.Forbidden("选中的用户中包含自己，不可批量修改自己角色")
		}
	}
	affected, err := s.store.BatchUpdateRole(ctx, ids, role)
	if err != nil {
		return 0, err
	}
	log.Info().Int64("affected", affected).Str("role", role).Msg("批量更新用户角色")
	s.publishBatchRole(ctx, affected, role)
	// 角色变更后吊销全部目标用户 session，强制重登即时生效新角色
	s.revokeSessions(ctx, idStrings(ids)...)
	return affected, nil
}

// publishEvents 发布聚合根累积的领域事件（审计订阅者消费）
func (s *Service) publishEvents(ctx context.Context, u *domainuser.User) {
	events := u.PullEvents()
	if len(events) == 0 {
		return
	}
	if err := s.bus.Publish(ctx, events); err != nil {
		log.Warn().Err(err).Msg("发布用户管理事件失败")
	}
}

// publishBatchStatus 发布批量状态变更事件（聚合根不参与批量 SQL，手动构造）
func (s *Service) publishBatchStatus(ctx context.Context, affected int64, isActive bool) {
	if err := s.bus.Publish(ctx, []shared.DomainEvent{domainuser.NewBatchUserStatusChanged(affected, isActive)}); err != nil {
		log.Warn().Err(err).Msg("发布批量状态事件失败")
	}
}

// publishBatchRole 发布批量角色变更事件（聚合根不参与批量 SQL，手动构造）
func (s *Service) publishBatchRole(ctx context.Context, affected int64, role string) {
	if err := s.bus.Publish(ctx, []shared.DomainEvent{domainuser.NewBatchUserRoleChanged(affected, role)}); err != nil {
		log.Warn().Err(err).Msg("发布批量角色事件失败")
	}
}

func parseIDs(idStrs []string) ([]shared.ID, error) {
	ids := make([]shared.ID, 0, len(idStrs))
	for _, s := range idStrs {
		id, err := shared.ParseID(s)
		if err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, nil
}

func toDTO(u *domainuser.User) UserDTO {
	dto := UserDTO{
		ID: u.GetID().String(), Username: u.Username().String(), DisplayName: u.DisplayName().String(), Email: u.Email().String(),
		Role: string(u.Role()), IsRoot: u.IsRoot(),
		EmailVerified: u.EmailVerified(), IsActive: u.IsActive(),
		IsDeleted:     u.IsDeleted(),
		AvatarURL:     u.AvatarURL(), Bio: u.Bio(),
		CreatedAt:    u.CreatedAt().Format("2006-01-02T15:04:05Z07:00"),
		LoginMethods: loginMethods(u),
	}
	return dto
}

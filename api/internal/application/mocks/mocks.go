// Package mocks 提供 application 层测试用的 mock 实现。
//
// 手写 mock（而非 gomock 生成），避免引入代码生成工具链，
// 配合 testify/mock 使用，简洁直观。
package mocks

import (
	"context"
	"time"

	"github.com/stretchr/testify/mock"

	appshared "violet-api/internal/application/shared"
	"violet-api/internal/domain/announcement"
	domaincomment "violet-api/internal/domain/comment"
	"violet-api/internal/domain/permission"
	"violet-api/internal/domain/role"
	domainsession "violet-api/internal/domain/session"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

// ============================================================
// Role Repository Mock
// ============================================================

// MockRoleRepository role.RoleRepository 的 mock 实现
type MockRoleRepository struct{ mock.Mock }

func (m *MockRoleRepository) FindByID(ctx context.Context, id int32) (*role.Role, error) {
	args := m.Called(ctx, id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*role.Role), args.Error(1)
}

func (m *MockRoleRepository) FindByName(ctx context.Context, name role.RoleName) (*role.Role, error) {
	args := m.Called(ctx, name)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*role.Role), args.Error(1)
}

func (m *MockRoleRepository) FindAll(ctx context.Context) ([]*role.Role, error) {
	args := m.Called(ctx)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]*role.Role), args.Error(1)
}

func (m *MockRoleRepository) FindPage(ctx context.Context, q shared.PageQuery) (shared.PageResult[*role.Role], error) {
	args := m.Called(ctx, q)
	if args.Get(0) == nil {
		return shared.PageResult[*role.Role]{}, args.Error(1)
	}
	return args.Get(0).(shared.PageResult[*role.Role]), args.Error(1)
}

func (m *MockRoleRepository) ExistsByName(ctx context.Context, name role.RoleName) (bool, error) {
	args := m.Called(ctx, name)
	return args.Bool(0), args.Error(1)
}

func (m *MockRoleRepository) Save(ctx context.Context, r *role.Role) (int32, error) {
	args := m.Called(ctx, r)
	return int32(args.Int(0)), args.Error(1)
}

func (m *MockRoleRepository) SavePermissions(ctx context.Context, roleID int32, codes []string) error {
	return m.Called(ctx, roleID, codes).Error(0)
}

func (m *MockRoleRepository) Delete(ctx context.Context, id int32) error {
	return m.Called(ctx, id).Error(0)
}

func (m *MockRoleRepository) CountUsers(ctx context.Context, roleID int32) (int64, error) {
	args := m.Called(ctx, roleID)
	return args.Get(0).(int64), args.Error(1)
}

func (m *MockRoleRepository) CountUsersByIDs(ctx context.Context, roleIDs []int32) (map[int32]int64, error) {
	args := m.Called(ctx, roleIDs)
	if args.Get(0) == nil {
		return map[int32]int64{}, args.Error(1)
	}
	return args.Get(0).(map[int32]int64), args.Error(1)
}

// ============================================================
// Permission Repository Mock
// ============================================================

// MockPermissionRepository permission.PermissionRepository 的 mock 实现
type MockPermissionRepository struct{ mock.Mock }

func (m *MockPermissionRepository) FindByID(ctx context.Context, id int32) (*permission.Permission, error) {
	args := m.Called(ctx, id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*permission.Permission), args.Error(1)
}

func (m *MockPermissionRepository) FindByCode(ctx context.Context, code permission.Code) (*permission.Permission, error) {
	args := m.Called(ctx, code)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*permission.Permission), args.Error(1)
}

func (m *MockPermissionRepository) FindAll(ctx context.Context) ([]*permission.Permission, error) {
	args := m.Called(ctx)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]*permission.Permission), args.Error(1)
}

func (m *MockPermissionRepository) ExistsByCode(ctx context.Context, code permission.Code) (bool, error) {
	args := m.Called(ctx, code)
	return args.Bool(0), args.Error(1)
}

func (m *MockPermissionRepository) Save(ctx context.Context, p *permission.Permission) (int32, error) {
	args := m.Called(ctx, p)
	return int32(args.Int(0)), args.Error(1)
}

func (m *MockPermissionRepository) Delete(ctx context.Context, id int32) error {
	return m.Called(ctx, id).Error(0)
}

func (m *MockPermissionRepository) CountRoles(ctx context.Context, id int32) (int64, error) {
	args := m.Called(ctx, id)
	return args.Get(0).(int64), args.Error(1)
}

// ============================================================
// EventBus Mock
// ============================================================

// MockEventBus application/shared.EventBus 的 mock 实现
type MockEventBus struct{ mock.Mock }

func (m *MockEventBus) Publish(ctx context.Context, events []shared.DomainEvent) error {
	return m.Called(ctx, events).Error(0)
}

func (m *MockEventBus) Subscribe(eventName string, handler appshared.EventHandler) {
	m.Called(eventName, handler)
}

// ============================================================
// SessionStore Mock
// ============================================================

// MockSessionStore application/shared.SessionStore 的 mock 实现
type MockSessionStore struct{ mock.Mock }

func (m *MockSessionStore) Create(ctx context.Context, sess *domainsession.Session, idleTTL time.Duration) error {
	return m.Called(ctx, sess, idleTTL).Error(0)
}

func (m *MockSessionStore) Get(ctx context.Context, id domainsession.ID) (*domainsession.Session, error) {
	args := m.Called(ctx, id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*domainsession.Session), args.Error(1)
}

func (m *MockSessionStore) Touch(ctx context.Context, sess *domainsession.Session, idleTTL time.Duration) error {
	return m.Called(ctx, sess, idleTTL).Error(0)
}

func (m *MockSessionStore) DeleteForUser(ctx context.Context, userID string, id domainsession.ID) error {
	return m.Called(ctx, userID, id).Error(0)
}

func (m *MockSessionStore) DeleteByUser(ctx context.Context, userID string) error {
	return m.Called(ctx, userID).Error(0)
}

// ============================================================
// User Repository Mock
// ============================================================

// MockUserRepository user.UserRepository 的 mock 实现
type MockUserRepository struct{ mock.Mock }

func (m *MockUserRepository) FindByID(ctx context.Context, id shared.ID) (*domainuser.User, error) {
	args := m.Called(ctx, id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*domainuser.User), args.Error(1)
}

func (m *MockUserRepository) FindByIDs(ctx context.Context, ids []shared.ID) ([]*domainuser.User, error) {
	args := m.Called(ctx, ids)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]*domainuser.User), args.Error(1)
}

func (m *MockUserRepository) FindByEmail(ctx context.Context, email domainuser.Email) (*domainuser.User, error) {
	args := m.Called(ctx, email)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*domainuser.User), args.Error(1)
}

func (m *MockUserRepository) FindByUsername(ctx context.Context, username domainuser.Username) (*domainuser.User, error) {
	args := m.Called(ctx, username)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*domainuser.User), args.Error(1)
}

func (m *MockUserRepository) FindByGoogleID(ctx context.Context, googleID string) (*domainuser.User, error) {
	args := m.Called(ctx, googleID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*domainuser.User), args.Error(1)
}

func (m *MockUserRepository) FindByGithubID(ctx context.Context, githubID string) (*domainuser.User, error) {
	args := m.Called(ctx, githubID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*domainuser.User), args.Error(1)
}

func (m *MockUserRepository) FindByIDsForDisplay(ctx context.Context, ids []shared.ID) ([]*domainuser.User, error) {
	args := m.Called(ctx, ids)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]*domainuser.User), args.Error(1)
}

func (m *MockUserRepository) ListContacts(ctx context.Context, query string, excludeID shared.ID, afterUsername string, afterID shared.ID, limit int) ([]*domainuser.User, error) {
	args := m.Called(ctx, query, excludeID, afterUsername, afterID, limit)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]*domainuser.User), args.Error(1)
}

func (m *MockUserRepository) ExistsByEmail(ctx context.Context, email domainuser.Email) (bool, error) {
	args := m.Called(ctx, email)
	return args.Bool(0), args.Error(1)
}

func (m *MockUserRepository) ExistsByUsername(ctx context.Context, username domainuser.Username) (bool, error) {
	args := m.Called(ctx, username)
	return args.Bool(0), args.Error(1)
}

func (m *MockUserRepository) Save(ctx context.Context, u *domainuser.User) error {
	return m.Called(ctx, u).Error(0)
}

func (m *MockUserRepository) Delete(ctx context.Context, id shared.ID) error {
	return m.Called(ctx, id).Error(0)
}

func (m *MockUserRepository) Count(ctx context.Context) (int64, error) {
	args := m.Called(ctx)
	return args.Get(0).(int64), args.Error(1)
}

// ============================================================
// Announcement Repository Mock
// ============================================================

// MockAnnouncementRepository announcement.AnnouncementRepository 的 mock 实现
type MockAnnouncementRepository struct{ mock.Mock }

func (m *MockAnnouncementRepository) FindByID(ctx context.Context, id int32) (*announcement.Announcement, error) {
	args := m.Called(ctx, id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*announcement.Announcement), args.Error(1)
}

func (m *MockAnnouncementRepository) FindAll(ctx context.Context) ([]*announcement.Announcement, error) {
	args := m.Called(ctx)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]*announcement.Announcement), args.Error(1)
}

func (m *MockAnnouncementRepository) FindFilteredPage(ctx context.Context, f announcement.ListFilter, q shared.PageQuery) (shared.PageResult[*announcement.Announcement], error) {
	args := m.Called(ctx, f, q)
	if args.Get(0) == nil {
		return shared.PageResult[*announcement.Announcement]{}, args.Error(1)
	}
	return args.Get(0).(shared.PageResult[*announcement.Announcement]), args.Error(1)
}

func (m *MockAnnouncementRepository) CountByState(ctx context.Context, keyword string, now time.Time) (announcement.StateCounts, error) {
	args := m.Called(ctx, keyword, now)
	return args.Get(0).(announcement.StateCounts), args.Error(1)
}

func (m *MockAnnouncementRepository) FindActive(ctx context.Context) ([]*announcement.Announcement, error) {
	args := m.Called(ctx)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]*announcement.Announcement), args.Error(1)
}

func (m *MockAnnouncementRepository) Save(ctx context.Context, a *announcement.Announcement) (int32, error) {
	args := m.Called(ctx, a)
	return int32(args.Int(0)), args.Error(1)
}

func (m *MockAnnouncementRepository) Delete(ctx context.Context, id int32) error {
	return m.Called(ctx, id).Error(0)
}

// ============================================================
// Comment Repository Mock
// ============================================================

// MockCommentRepository domaincomment.CommentRepository 的 mock 实现
type MockCommentRepository struct{ mock.Mock }

func (m *MockCommentRepository) FindByID(ctx context.Context, id shared.ID) (*domaincomment.Comment, error) {
	args := m.Called(ctx, id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*domaincomment.Comment), args.Error(1)
}

func (m *MockCommentRepository) FindByIDs(ctx context.Context, ids []shared.ID) ([]*domaincomment.Comment, error) {
	args := m.Called(ctx, ids)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]*domaincomment.Comment), args.Error(1)
}

func (m *MockCommentRepository) FindPage(ctx context.Context, filter domaincomment.ListFilter, q shared.PageQuery) (shared.PageResult[*domaincomment.Comment], error) {
	args := m.Called(ctx, filter, q)
	if args.Get(0) == nil {
		return shared.PageResult[*domaincomment.Comment]{}, args.Error(1)
	}
	return args.Get(0).(shared.PageResult[*domaincomment.Comment]), args.Error(1)
}

func (m *MockCommentRepository) CountPending(ctx context.Context) (int64, error) {
	args := m.Called(ctx)
	return args.Get(0).(int64), args.Error(1)
}

func (m *MockCommentRepository) CountByStatus(ctx context.Context, anchorFilter domaincomment.AnchorFilter) (domaincomment.StatusCounts, error) {
	args := m.Called(ctx, anchorFilter)
	return args.Get(0).(domaincomment.StatusCounts), args.Error(1)
}

func (m *MockCommentRepository) CountApprovedByUser(ctx context.Context, userID shared.ID) (int64, error) {
	args := m.Called(ctx, userID)
	return args.Get(0).(int64), args.Error(1)
}

func (m *MockCommentRepository) CountByPostAndAnon(ctx context.Context, postID shared.ID, ipHash, email string) (int64, error) {
	args := m.Called(ctx, postID, ipHash, email)
	return args.Get(0).(int64), args.Error(1)
}

func (m *MockCommentRepository) CountAnnotationsByBlock(ctx context.Context, postID shared.ID, status string, viewerUserID *shared.ID) ([]domaincomment.BlockCount, error) {
	args := m.Called(ctx, postID, status, viewerUserID)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]domaincomment.BlockCount), args.Error(1)
}

func (m *MockCommentRepository) FindPageWithPost(ctx context.Context, filter domaincomment.ListFilter, q shared.PageQuery) (shared.PageResult[*domaincomment.CommentWithPost], error) {
	args := m.Called(ctx, filter, q)
	if args.Get(0) == nil {
		return shared.PageResult[*domaincomment.CommentWithPost]{}, args.Error(1)
	}
	return args.Get(0).(shared.PageResult[*domaincomment.CommentWithPost]), args.Error(1)
}

func (m *MockCommentRepository) Stats(ctx context.Context, status string) ([]domaincomment.PostCommentStat, error) {
	args := m.Called(ctx, status)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]domaincomment.PostCommentStat), args.Error(1)
}

func (m *MockCommentRepository) FindByIDWithPost(ctx context.Context, id shared.ID) (*domaincomment.CommentWithPost, error) {
	args := m.Called(ctx, id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*domaincomment.CommentWithPost), args.Error(1)
}

func (m *MockCommentRepository) BatchUpdateStatus(ctx context.Context, ids []shared.ID, status string) ([]shared.ID, error) {
	args := m.Called(ctx, ids, status)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]shared.ID), args.Error(1)
}

func (m *MockCommentRepository) Save(ctx context.Context, c *domaincomment.Comment) error {
	return m.Called(ctx, c).Error(0)
}

func (m *MockCommentRepository) SaveReplyAndApproveParent(ctx context.Context, reply *domaincomment.Comment, parentID shared.ID) error {
	return m.Called(ctx, reply, parentID).Error(0)
}

func (m *MockCommentRepository) UpdateStatus(ctx context.Context, id shared.ID, status string) error {
	return m.Called(ctx, id, status).Error(0)
}

func (m *MockCommentRepository) Delete(ctx context.Context, id shared.ID) error {
	return m.Called(ctx, id).Error(0)
}

// ============================================================
// CodeStore Mock（评论模块专用，与 auth 共用接口）
// ============================================================

// MockCommentCodeStore appshared.CodeStore 的 mock 实现（评论测试专用，避免与 auth mock 串扰）
type MockCommentCodeStore struct{ mock.Mock }

func (m *MockCommentCodeStore) Store(ctx context.Context, prefix, identifier, codeHash string) error {
	return m.Called(ctx, prefix, identifier, codeHash).Error(0)
}

func (m *MockCommentCodeStore) Verify(ctx context.Context, prefix, identifier, codeHash string) (bool, error) {
	args := m.Called(ctx, prefix, identifier, codeHash)
	return args.Bool(0), args.Error(1)
}

// ============================================================
// EmailSender Mock（评论模块专用）
// ============================================================

// MockCommentEmailSender 评论模块 EmailSender 的 mock 实现。
// 实现 application/comment.EmailSender 接口（SendVerificationCode）。
type MockCommentEmailSender struct{ mock.Mock }

func (m *MockCommentEmailSender) SendVerificationCode(ctx context.Context, email, code string) error {
	return m.Called(ctx, email, code).Error(0)
}

// 编译期断言
var (
	_ appshared.EventBus                  = (*MockEventBus)(nil)
	_ appshared.SessionStore              = (*MockSessionStore)(nil)
	_ appshared.CodeStore                 = (*MockCommentCodeStore)(nil)
	_ domainuser.UserRepository           = (*MockUserRepository)(nil)
	_ announcement.AnnouncementRepository = (*MockAnnouncementRepository)(nil)
	_ domaincomment.CommentRepository     = (*MockCommentRepository)(nil)
)

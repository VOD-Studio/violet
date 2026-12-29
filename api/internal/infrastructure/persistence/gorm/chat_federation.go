package gorm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	appchat "violet-api/internal/application/chat"
	appmofubot "violet-api/internal/application/mofubot"
	chat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/upload"
	domainuser "violet-api/internal/domain/user"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

var (
	invalidFederationInput = appchat.FederationError{Status: 400, Code: v1.ErrorCodeInvalidRequest}
	federationNotFound     = appchat.FederationError{Status: 404, Code: v1.ErrorCodeNotFound}
	federationConflict     = appchat.FederationError{Status: 409, Code: v1.ErrorCodeConflict}
	federationForbidden    = appchat.FederationError{Status: 403, Code: v1.ErrorCodeForbidden}
	shadowForbidden        = appchat.FederationError{Status: 403, Code: v1.ErrorCodeShadowUserForbidden}
	roomArchived           = appchat.FederationError{Status: 409, Code: v1.ErrorCodeRoomArchived}
)

type ChatFederationRepository struct {
	db              *gorm.DB
	domain          string
	uploadDir       string
	uploadURLPrefix string
	siteAdmin       func(role string, root bool) bool
}

func NewChatFederationRepository(db *gorm.DB, domain string) *ChatFederationRepository {
	return &ChatFederationRepository{db: db, domain: domain, uploadURLPrefix: upload.CanonicalUploadPrefix("")}
}

// WithUploadConfig 配置本站上传目录与公开 URL 前缀，用于校验和提供本地用户头像文件。
func (r *ChatFederationRepository) WithUploadConfig(dir, prefix string) {
	r.uploadDir = dir
	r.uploadURLPrefix = upload.CanonicalUploadPrefix(prefix)
}

// WithSiteAdmin 设置站点管理员的判断方式，决定谁能同意外站机器人的权限申请；不设置时没有人能同意。
func (r *ChatFederationRepository) WithSiteAdmin(check func(role string, root bool) bool) {
	r.siteAdmin = check
}

// isSiteAdmin 只对能登录的本站账号返回 true。
func (r *ChatFederationRepository) isSiteAdmin(db *gorm.DB, user uuid.UUID) (bool, error) {
	if r.siteAdmin == nil {
		return false, nil
	}
	var row struct {
		Role   string
		IsRoot bool
	}
	err := db.Table("users").Select("role, is_root").
		Where("id = ? AND federation_id IS NULL AND is_active AND deleted_at IS NULL AND email NOT LIKE '%@bot.violet.invalid'", user).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	return err == nil && r.siteAdmin(row.Role, row.IsRoot), err
}

var userAddress = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}@[a-z0-9][a-z0-9.-]{0,252}$`)

func remoteAddress(address, local string) bool {
	return userAddress.MatchString(address) && !strings.HasSuffix(address, "@"+local)
}

func shortText(s string, max int) string {
	runes := []rune(strings.TrimSpace(strings.ReplaceAll(s, "\x00", "")))
	if len(runes) > max {
		runes = runes[:max]
	}
	return string(runes)
}

func federationID(id string) (uuid.UUID, error) {
	parsed, err := uuid.Parse(id)
	if err != nil || parsed == uuid.Nil {
		return uuid.Nil, federationNotFound
	}
	return parsed, nil
}

func federationError(err error) error {
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return federationNotFound
	}
	return err
}

type federationShadow struct {
	ID                     uuid.UUID
	FederationID           string
	DisplayName            string
	AvatarURL              string
	Bio                    string
	FederationIsBot        bool
	FederationBadges       []byte
	FederationAnonymizedAt *time.Time
	UpdatedAt              time.Time
}

func decodeFederationBadges(raw []byte) []domainuser.SiteBadge {
	if len(raw) == 0 {
		return nil
	}
	var parsed []domainuser.SiteBadge
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil
	}
	return domainuser.NormalizeSiteBadges(parsed)
}

func encodeFederationBadges(badges []domainuser.SiteBadge) []byte {
	normalized := domainuser.NormalizeSiteBadges(badges)
	if len(normalized) == 0 {
		return []byte("[]")
	}
	raw, err := json.Marshal(normalized)
	if err != nil {
		return []byte("[]")
	}
	return raw
}

func (u federationShadow) record() v1.ShadowUser {
	avatarMediaID, _ := appchat.ExtractFederationProxyMediaID(u.AvatarURL)
	if u.FederationAnonymizedAt != nil {
		avatarMediaID = ""
	}
	return v1.ShadowUser{
		LocalUserID: u.ID.String(), FederationID: u.FederationID, DisplayName: u.DisplayName,
		AvatarURL: u.AvatarURL, AvatarMediaID: avatarMediaID, Bio: u.Bio, IsBot: u.FederationIsBot,
		Anonymized: u.FederationAnonymizedAt != nil, UpdatedAt: u.UpdatedAt.UTC(),
	}
}

func (u federationShadow) recordWithBadges() appchat.FederatedShadowUser {
	var badges []domainuser.SiteBadge
	if u.FederationAnonymizedAt == nil {
		badges = decodeFederationBadges(u.FederationBadges)
	}
	return appchat.FederatedShadowUser{ShadowUser: u.record(), Badges: badges}
}

func (r *ChatFederationRepository) Shadow(ctx context.Context, address string) (v1.ShadowUser, error) {
	u, err := r.ShadowWithBadges(ctx, address)
	return u.ShadowUser, err
}

func (r *ChatFederationRepository) ShadowWithBadges(ctx context.Context, address string) (appchat.FederatedShadowUser, error) {
	var u federationShadow
	err := r.db.WithContext(ctx).Table("users").Where("federation_id = ?", address).Take(&u).Error
	return u.recordWithBadges(), federationError(err)
}

func (r *ChatFederationRepository) UpsertShadow(ctx context.Context, in v1.UpsertShadowUserRequest) (v1.ShadowUser, []chat.Event, error) {
	u, events, err := r.UpsertShadowWithBadges(ctx, appchat.FederatedUpsertShadowRequest{UpsertShadowUserRequest: in})
	return u.ShadowUser, events, err
}

func (r *ChatFederationRepository) UpsertShadowWithBadges(ctx context.Context, in appchat.FederatedUpsertShadowRequest) (appchat.FederatedShadowUser, []chat.Event, error) {
	if !remoteAddress(in.FederationID, r.domain) || strings.TrimSpace(in.DisplayName) == "" {
		return appchat.FederatedShadowUser{}, nil, invalidFederationInput
	}
	avatar := ""
	// 优先保留边车传入的合法 AvatarURL（满足 Kizuna Adapter v1 契约）；若仅提供 AvatarMediaID 则落库为同源代理路径。
	if _, ok := appchat.ExtractFederationProxyMediaID(in.AvatarURL); ok {
		avatar = strings.TrimSpace(in.AvatarURL)
	} else if mediaID := strings.TrimSpace(in.AvatarMediaID); userAddress.MatchString(mediaID) {
		avatar = appchat.FederatedAvatarProxyURL(mediaID)
	}
	badgesJSON := string(encodeFederationBadges(in.Badges))
	var current federationShadow
	var events []chat.Event
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var previous federationShadow
		prevErr := tx.Table("users").Where("federation_id = ?", in.FederationID).Take(&previous).Error
		existed := prevErr == nil
		if prevErr != nil && !errors.Is(prevErr, gorm.ErrRecordNotFound) {
			return prevErr
		}
		id := uuid.New()
		if err := tx.Exec(`INSERT INTO users (id, username, email, password_hash, federation_id, display_name, avatar_url, bio, federation_is_bot, federation_badges)
			VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?::jsonb) ON CONFLICT (federation_id) DO UPDATE SET
				display_name = EXCLUDED.display_name, avatar_url = EXCLUDED.avatar_url, bio = EXCLUDED.bio,
				federation_is_bot = EXCLUDED.federation_is_bot, federation_badges = EXCLUDED.federation_badges, updated_at = now()
			WHERE users.federation_anonymized_at IS NULL`, id, "remote_"+strings.ReplaceAll(id.String(), "-", "")[:24],
			"shadow+"+id.String()+"@kizuna.violet.invalid", in.FederationID, shortText(in.DisplayName, 32), avatar, shortText(in.Bio, 500), in.IsBot, badgesJSON).Error; err != nil {
			return err
		}
		if err := tx.Table("users").Where("federation_id = ?", in.FederationID).Take(&current).Error; err != nil {
			return federationError(err)
		}
		// 仅在已有活跃影子用户的资料实际变化时广播刷新，避免定期 TTL 续签制造无谓推送。
		prevBadges := string(encodeFederationBadges(decodeFederationBadges(previous.FederationBadges)))
		currBadges := string(encodeFederationBadges(decodeFederationBadges(current.FederationBadges)))
		if existed && current.FederationAnonymizedAt == nil &&
			(previous.DisplayName != current.DisplayName || previous.AvatarURL != current.AvatarURL || previous.Bio != current.Bio ||
				previous.FederationIsBot != current.FederationIsBot || prevBadges != currBadges) {
			var err error
			events, err = shadowProfileChangedEvents(tx, current.ID)
			return err
		}
		return nil
	})
	if err != nil {
		return appchat.FederatedShadowUser{}, nil, err
	}
	return current.recordWithBadges(), events, nil
}

func (r *ChatFederationRepository) ListShadows(ctx context.Context, after string, limit int) (v1.ShadowUserListResponse, error) {
	pageWithBadges, err := r.ListShadowsWithBadges(ctx, after, limit)
	page := v1.ShadowUserListResponse{Items: make([]v1.ShadowUser, 0, len(pageWithBadges.Items)), NextCursor: pageWithBadges.NextCursor, HasMore: pageWithBadges.HasMore}
	for _, item := range pageWithBadges.Items {
		page.Items = append(page.Items, item.ShadowUser)
	}
	return page, err
}

func (r *ChatFederationRepository) ListShadowsWithBadges(ctx context.Context, after string, limit int) (appchat.FederatedShadowUserListResponse, error) {
	var rows []federationShadow
	err := r.db.WithContext(ctx).Table("users").Where("federation_id > ?", after).Order("federation_id").Limit(limit + 1).Find(&rows).Error
	page := appchat.FederatedShadowUserListResponse{Items: []appchat.FederatedShadowUser{}, HasMore: len(rows) > limit}
	for _, u := range rows[:min(len(rows), limit)] {
		page.Items = append(page.Items, u.recordWithBadges())
		page.NextCursor = u.FederationID
	}
	return page, err
}

func (r *ChatFederationRepository) AnonymizeShadow(ctx context.Context, address string, in v1.AnonymizeShadowUserRequest) (v1.ShadowUser, []chat.Event, error) {
	u, events, err := r.AnonymizeShadowWithBadges(ctx, address, in)
	return u.ShadowUser, events, err
}

func (r *ChatFederationRepository) AnonymizeShadowWithBadges(ctx context.Context, address string, in v1.AnonymizeShadowUserRequest) (appchat.FederatedShadowUser, []chat.Event, error) {
	if in.EventFederationID == "" {
		return appchat.FederatedShadowUser{}, nil, invalidFederationInput
	}
	name := shortText(in.PlaceholderName, 32)
	if name == "" {
		name = "已注销用户"
	}
	var current federationShadow
	var events []chat.Event
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		res := tx.Exec(`UPDATE users SET display_name = ?, avatar_url = '', bio = '', federation_badges = '[]'::jsonb, updated_at = now(), federation_anonymized_at = now()
			WHERE federation_id = ? AND federation_anonymized_at IS NULL`, name, address)
		if res.Error != nil {
			return res.Error
		}
		if err := tx.Table("users").Where("federation_id = ?", address).Take(&current).Error; err != nil {
			return federationError(err)
		}
		if res.RowsAffected > 0 {
			var err error
			events, err = shadowProfileChangedEvents(tx, current.ID)
			return err
		}
		return nil
	})
	if err != nil {
		return appchat.FederatedShadowUser{}, nil, err
	}
	return current.recordWithBadges(), events, nil
}

func shadowProfileChangedEvents(tx *gorm.DB, userID uuid.UUID) ([]chat.Event, error) {
	var roomIDs []uuid.UUID
	if err := tx.Table("chat_conversation_members").
		Where("user_id = ? AND left_at IS NULL", userID).
		Pluck("conversation_id", &roomIDs).Error; err != nil {
		return nil, err
	}
	var all []chat.Event
	for _, roomID := range roomIDs {
		roomEvents, err := federationChatEvents(tx, roomID, chat.EventMemberChanged, map[string]any{"user_id": userID.String()})
		if err != nil {
			return nil, err
		}
		all = append(all, roomEvents...)
	}
	return all, nil
}

// federationRoomRow 逐列接收 roomQuery 的结果。不能内嵌 v1.Room：契约里的嵌套结构不是数据库列，GORM 会拒绝整个类型。
type federationRoomRow struct {
	LocalRoomID      string
	Name             string
	Kind             v1.RoomKind
	Federated        bool
	FederationRoomID string
	Role             v1.FederationRole
	OwnerDomain      string
	ReadOnly         bool
	UpdatedAt        time.Time
}

func (row federationRoomRow) room() v1.Room {
	room := v1.Room{
		LocalRoomID: row.LocalRoomID, Name: row.Name, Kind: row.Kind, Federated: row.Federated,
		FederationRoomID: row.FederationRoomID, Role: row.Role, OwnerDomain: row.OwnerDomain, ReadOnly: row.ReadOnly,
	}
	if row.Kind == v1.RoomKindGroup {
		// 站内房间本来就能请机器人，互联后不收紧。不声明时边车会拒绝所有机器人加入。
		room.Access = &v1.RoomAccessPolicy{JoinRule: v1.JoinRuleInvite, BotAdmission: true}
	}
	return room
}

func roomQuery(db *gorm.DB) *gorm.DB {
	return db.Table("chat_conversations c").Joins("LEFT JOIN chat_federation_rooms f ON f.room_id = c.id").Select(`
		c.id::text AS local_room_id, coalesce(nullif(c.title, ''), '聊天房间') AS name,
		CASE c.kind WHEN 'room' THEN 'group' WHEN 'direct' THEN 'direct' ELSE c.kind END AS kind,
		coalesce(NOT f.read_only, false) AS federated, coalesce(f.federation_id, '') AS federation_room_id,
		coalesce(f.role, 'none') AS role, coalesce(f.owner_domain, '') AS owner_domain,
		coalesce(f.read_only, false) AS read_only, c.updated_at`)
}

func findFederationRoom(db *gorm.DB, id uuid.UUID) (v1.Room, error) {
	var row federationRoomRow
	err := roomQuery(db).Where("c.id = ?", id).Take(&row).Error
	return row.room(), federationError(err)
}

func (r *ChatFederationRepository) Room(ctx context.Context, id uuid.UUID) (v1.Room, error) {
	return findFederationRoom(r.db.WithContext(ctx), id)
}

func sharedRoomQuery(db *gorm.DB, member uuid.UUID) *gorm.DB {
	return db.Table("chat_conversations c").
		Joins("JOIN chat_federation_rooms f ON f.room_id = c.id AND f.role = 'mirror' AND NOT f.read_only").
		Joins("JOIN chat_conversation_members m ON m.conversation_id = c.id AND m.user_id = ? AND m.left_at IS NULL", member).
		Where("c.kind = 'room'")
}

// SharedRoom 返回 owner 持有、member 也在里面的群，有几个时取最近有动静的；没有时返回 uuid.Nil。
func (r *ChatFederationRepository) SharedRoom(ctx context.Context, owner string, member uuid.UUID) (uuid.UUID, error) {
	var rooms []uuid.UUID
	err := sharedRoomQuery(r.db.WithContext(ctx), member).Where("f.owner_domain = ?", owner).
		Order("c.updated_at DESC, c.id").Limit(1).Pluck("c.id", &rooms).Error
	if err != nil || len(rooms) == 0 {
		return uuid.Nil, err
	}
	return rooms[0], nil
}

// pendingGrantUntil 取本群最近一张群权限申请卡片的答复期限，已有结果或已经过期时为空。
//
// 全站申请的卡片也发在群里，不能算作本群的申请；旧版边车没有写明范围，不显示。
const pendingGrantUntil = `(SELECT CASE WHEN coalesce(g.content->'result'->>'status', 'pending') IN ('pending', 'answering')
	AND (g.content->>'expires_at')::timestamptz > now() THEN (g.content->>'expires_at')::timestamptz END
	FROM chat_federation_messages g JOIN chat_messages gm ON gm.id = g.message_id
	WHERE g.room_id = shared_rooms.id::uuid AND gm.sender_id = ? AND g.event_type = ? AND gm.deleted_at IS NULL
		AND g.content->>'kind' = ? AND g.content->>'scope' = 'room'
	ORDER BY gm.created_at DESC, gm.id DESC LIMIT 1)`

// SharedRooms 单次查询中按持有方限制群数，各站优先显示最近更新的群。
func (r *ChatFederationRepository) SharedRooms(ctx context.Context, owners []string, member uuid.UUID, limit int) (map[string][]appmofubot.GrantRoom, error) {
	if len(owners) == 0 {
		return nil, nil
	}
	db := r.db.WithContext(ctx)
	ranked := sharedRoomQuery(db, member).Where("f.owner_domain IN ?", owners).Select(`
		c.id::text AS id, c.title AS name, f.owner_domain,
		row_number() OVER (PARTITION BY f.owner_domain ORDER BY c.updated_at DESC, c.id) AS room_rank`)
	var rows []struct {
		OwnerDomain string
		appmofubot.GrantRoom
	}
	if err := db.Table("(?) AS shared_rooms", ranked).Select("id, name, owner_domain, "+pendingGrantUntil+" AS pending_until", member, v1.EventExtCardCreate, v1.CardKindGrant).
		Where("room_rank <= ?", limit).Order("owner_domain, room_rank").Scan(&rows).Error; err != nil {
		return nil, err
	}
	out := make(map[string][]appmofubot.GrantRoom)
	for _, row := range rows {
		room := row.GrantRoom
		if strings.TrimSpace(room.Name) == "" {
			room.Name = room.ID
		}
		out[row.OwnerDomain] = append(out[row.OwnerDomain], room)
	}
	return out, nil
}

func (r *ChatFederationRepository) HasSharedRoom(ctx context.Context, owner string, room, member uuid.UUID) (bool, error) {
	var count int64
	err := sharedRoomQuery(r.db.WithContext(ctx), member).Where("c.id = ? AND f.owner_domain = ?", room, owner).Count(&count).Error
	return count > 0, err
}

// RoomsByIDs 批量读取会话的联邦元数据，消除会话列表 N+1。
func (r *ChatFederationRepository) RoomsByIDs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]v1.Room, error) {
	out := make(map[uuid.UUID]v1.Room, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	var rows []federationRoomRow
	if err := roomQuery(r.db.WithContext(ctx)).Where("c.id IN ?", ids).Find(&rows).Error; err != nil {
		return nil, federationError(err)
	}
	for _, row := range rows {
		if parsed, err := uuid.Parse(row.LocalRoomID); err == nil {
			out[parsed] = row.room()
		}
	}
	return out, nil
}

func (r *ChatFederationRepository) Rooms(ctx context.Context, role string, after string, limit int) (v1.RoomListResponse, error) {
	query := roomQuery(r.db.WithContext(ctx)).Where("f.room_id IS NOT NULL AND c.id::text > ?", after)
	if role != "" {
		query = query.Where("f.role = ?", role)
	}
	var rows []federationRoomRow
	err := query.Order("c.id").Limit(limit + 1).Find(&rows).Error
	page := v1.RoomListResponse{Items: []v1.Room{}, HasMore: len(rows) > limit}
	for _, row := range rows[:min(len(rows), limit)] {
		page.Items = append(page.Items, row.room())
		page.NextCursor = row.LocalRoomID
	}
	return page, err
}

func (row federationRoomRow) mirror() v1.MirrorRoom {
	return v1.MirrorRoom{
		LocalRoomID: row.LocalRoomID, FederationRoomID: row.FederationRoomID, Name: row.Name,
		Kind: row.Kind, OwnerDomain: row.OwnerDomain, ReadOnly: row.ReadOnly, UpdatedAt: row.UpdatedAt.UTC(),
	}
}

func (r *ChatFederationRepository) Mirror(ctx context.Context, address string) (v1.MirrorRoom, error) {
	var row federationRoomRow
	err := roomQuery(r.db.WithContext(ctx)).Where("f.role = 'mirror' AND f.federation_id = ?", address).Take(&row).Error
	return row.mirror(), federationError(err)
}

func (r *ChatFederationRepository) Mirrors(ctx context.Context, after string, limit int) (v1.MirrorRoomListResponse, error) {
	var rows []federationRoomRow
	err := roomQuery(r.db.WithContext(ctx)).Where("f.role = 'mirror' AND f.federation_id > ?", after).
		Order("f.federation_id").Limit(limit + 1).Find(&rows).Error
	page := v1.MirrorRoomListResponse{Items: []v1.MirrorRoom{}, HasMore: len(rows) > limit}
	for _, row := range rows[:min(len(rows), limit)] {
		page.Items = append(page.Items, row.mirror())
		page.NextCursor = row.FederationRoomID
	}
	return page, err
}

func (r *ChatFederationRepository) UpsertMirror(ctx context.Context, in v1.UpsertMirrorRoomRequest) (v1.MirrorRoom, error) {
	// 归属可以移交给别的站点，房间 ID 里的域名只说明在哪里创建。
	if !remoteAddress(in.FederationRoomID, r.domain) || !remoteAddress("owner@"+in.OwnerDomain, r.domain) ||
		(in.Kind != v1.RoomKindGroup && in.Kind != v1.RoomKindDirect) || strings.TrimSpace(in.Name) == "" {
		return v1.MirrorRoom{}, invalidFederationInput
	}
	name := shortText(in.Name, 80)
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 179))", in.FederationRoomID).Error; err != nil {
			return err
		}
		var existing federationRoomRow
		err := roomQuery(tx).Where("f.federation_id = ?", in.FederationRoomID).Take(&existing).Error
		if err == nil {
			if existing.Role != v1.FederationRoleMirror || existing.Kind != in.Kind {
				return federationConflict
			}
			if err := tx.Exec("UPDATE chat_federation_rooms SET owner_domain = ? WHERE room_id = ? AND owner_domain <> ?",
				in.OwnerDomain, existing.LocalRoomID, in.OwnerDomain).Error; err != nil {
				return err
			}
			return tx.Exec("UPDATE chat_conversations SET title = ?, updated_at = now() WHERE id = ? AND title <> ?", name, existing.LocalRoomID, name).Error
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		// The adapter creates mirrors before receiving the member snapshot. Use a non-login shell as the required FK until it arrives.
		id := uuid.New()
		shellID := uuid.NewSHA1(uuid.NameSpaceOID, []byte("violet:kizuna:mirror-owner"))
		if err := tx.Exec(`INSERT INTO users (id, username, email, password_hash) VALUES (?, 'kizuna_mirror_owner', 'mirror-owner@kizuna.violet.invalid', '')
			ON CONFLICT (id) DO NOTHING`, shellID).Error; err != nil {
			return err
		}
		kind := "room"
		if in.Kind == v1.RoomKindDirect {
			kind = "direct"
		}
		if err := tx.Create(&model.ChatConversation{ID: id, Kind: kind, Title: name, OwnerID: shellID}).Error; err != nil {
			return err
		}
		return tx.Exec("INSERT INTO chat_federation_rooms (room_id, federation_id, owner_domain, role) VALUES (?, ?, ?, 'mirror')", id, in.FederationRoomID, in.OwnerDomain).Error
	})
	if err != nil {
		return v1.MirrorRoom{}, err
	}
	return r.Mirror(ctx, in.FederationRoomID)
}

func (r *ChatFederationRepository) LocalUser(ctx context.Context, id uuid.UUID) (v1.LocalUser, error) {
	u, err := r.LocalUserWithBadges(ctx, id)
	return u.LocalUser, err
}

func (r *ChatFederationRepository) LocalUserWithBadges(ctx context.Context, id uuid.UUID) (appchat.FederatedLocalUser, error) {
	var row struct {
		LocalUserID, DisplayName, AvatarURL, Bio, FederationID, Role string
		IsRoot, IsShadow, CanLogin, IsBot                            bool
		AllowDM, ShareRead, SharePresence                            bool
		FederationBadges                                             []byte
	}
	err := r.db.WithContext(ctx).Table("users u").Joins("LEFT JOIN chat_user_settings s ON s.user_id = u.id").
		Select(`u.id::text AS local_user_id, coalesce(nullif(u.display_name, ''), u.username) AS display_name, u.avatar_url, u.bio,
			coalesce(u.federation_id, '') AS federation_id, u.role, u.is_root, u.federation_id IS NOT NULL AS is_shadow,
			u.is_active AND u.deleted_at IS NULL AND u.federation_id IS NULL AND u.email NOT LIKE '%@bot.violet.invalid' AS can_login,
			u.federation_is_bot OR EXISTS (SELECT 1 FROM chat_bots b WHERE b.user_id = u.id AND b.enabled) AS is_bot,
			coalesce(s.allow_federated_dm, true) AS allow_dm, coalesce(s.share_federated_read_receipts, true) AS share_read,
			coalesce(s.share_federated_presence AND NOT s.hide_online, false) AS share_presence,
			u.federation_badges`).
		Where("u.id = ? AND (u.deleted_at IS NULL OR u.federation_id IS NOT NULL)", id).Take(&row).Error
	avatarMediaID := ""
	if err == nil && !row.IsShadow && row.AvatarURL != "" &&
		(row.CanLogin && r.canServeLocalAvatar(ctx, row.AvatarURL) || row.IsBot && r.hasBotAvatar(ctx, row.AvatarURL)) {
		avatarMediaID = appchat.FormatFederationAvatarMediaID(id, row.AvatarURL)
	}
	siteAdmin := false
	if err == nil {
		siteAdmin, err = r.isSiteAdmin(r.db.WithContext(ctx), id)
	}
	var badges []domainuser.SiteBadge
	if err == nil {
		if row.IsShadow {
			badges = decodeFederationBadges(row.FederationBadges)
		} else {
			badges = domainuser.LocalSiteBadges(row.IsRoot, domainuser.Role(row.Role), row.IsBot)
		}
	}
	return appchat.FederatedLocalUser{
		LocalUser: v1.LocalUser{
			LocalUserID: row.LocalUserID, DisplayName: row.DisplayName, AvatarURL: row.AvatarURL,
			AvatarMediaID: avatarMediaID, Bio: row.Bio, FederationID: row.FederationID, IsShadow: row.IsShadow, IsBot: row.IsBot, CanLogin: row.CanLogin, IsSiteAdmin: siteAdmin,
			Privacy: v1.UserPrivacySettings{AllowFederatedDM: row.CanLogin && row.AllowDM, ShareReadReceipts: row.CanLogin && row.ShareRead, SharePresence: row.CanLogin && row.SharePresence},
		},
		Badges: badges,
	}, federationError(err)
}

func (r *ChatFederationRepository) UpdatePrivacy(ctx context.Context, id uuid.UUID, allow, read, presence *bool) error {
	return r.db.WithContext(ctx).Exec(`INSERT INTO chat_user_settings (user_id, allow_federated_dm, share_federated_read_receipts, share_federated_presence)
		VALUES (?, coalesce(?, true), coalesce(?, true), coalesce(?, false)) ON CONFLICT (user_id) DO UPDATE SET
		allow_federated_dm = coalesce(?, chat_user_settings.allow_federated_dm),
		share_federated_read_receipts = coalesce(?, chat_user_settings.share_federated_read_receipts),
		share_federated_presence = coalesce(?, chat_user_settings.share_federated_presence), updated_at = now()`,
		id, allow, read, presence, allow, read, presence).Error
}

func (r *ChatFederationRepository) Outbox(ctx context.Context, after string, limit int, wait time.Duration) (v1.OutboxResponse, error) {
	cursor := int64(0)
	if after != "" {
		var err error
		cursor, err = strconv.ParseInt(after, 10, 64)
		if err != nil || cursor < 0 {
			return v1.OutboxResponse{}, invalidFederationInput
		}
	}
	deadline := time.NewTimer(wait)
	defer deadline.Stop()
	tick := time.NewTicker(250 * time.Millisecond)
	defer tick.Stop()
	for {
		var rows []struct {
			Position       int64
			v1.OutboxEvent `gorm:"embedded"`
		}
		err := r.db.WithContext(ctx).Table("chat_federation_outbox").Select(`cursor AS position, event_id::text, event_type, local_room_id,
			federation_room_id, actor_local_user_id, txn_id, occurred_at, payload, fallback_text`).
			Where("cursor > ?", cursor).Order("cursor").Limit(limit + 1).Find(&rows).Error
		page := v1.OutboxResponse{Events: []v1.OutboxEvent{}, NextCursor: after, HasMore: len(rows) > limit}
		if err != nil {
			return page, err
		}
		for _, row := range rows[:min(len(rows), limit)] {
			event := row.OutboxEvent
			event.Cursor = strconv.FormatInt(row.Position, 10)
			event.OccurredAt = event.OccurredAt.UTC()
			event.Payload = r.addressMentions(event.Payload)
			page.Events = append(page.Events, event)
			page.NextCursor = event.Cursor
		}
		if len(page.Events) > 0 || wait == 0 {
			return page, nil
		}
		select {
		case <-ctx.Done():
			return page, ctx.Err()
		case <-deadline.C:
			return page, nil
		case <-tick.C:
		}
	}
}

func emitFederation(tx *gorm.DB, room v1.Room, actor uuid.UUID, event, txn string, payload any) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return tx.Exec("SELECT chat_federation_emit(?, ?, ?, ?, ?, ?::jsonb, '')", event, room.LocalRoomID, room.FederationRoomID, actor, txn, string(data)).Error
}

func withFederationRoom(tx *gorm.DB, id uuid.UUID, writable bool) (v1.Room, error) {
	var room model.ChatConversation
	if err := tx.Clauses(clause.Locking{Strength: "NO KEY UPDATE"}).Select("id").Take(&room, "id = ?", id).Error; err != nil {
		return v1.Room{}, federationError(err)
	}
	row, err := findFederationRoom(tx, id)
	if err == nil && writable && row.ReadOnly {
		return row, roomArchived
	}
	return row, err
}

func disableFederationTriggers(tx *gorm.DB) error {
	return tx.Exec("SELECT set_config('violet.kizuna_apply', 'yes', true)").Error
}

func markFederationApplied(tx *gorm.DB, event string) (bool, error) {
	if event == "" {
		return false, invalidFederationInput
	}
	result := tx.Exec("INSERT INTO chat_federation_applied (event_id) VALUES (?) ON CONFLICT DO NOTHING", event)
	return result.RowsAffected > 0, result.Error
}

func (r *ChatFederationRepository) userForAddress(tx *gorm.DB, address string) (uuid.UUID, error) {
	name, domain, ok := strings.Cut(address, "@")
	if !ok || !userAddress.MatchString(address) {
		return uuid.Nil, invalidFederationInput
	}
	var row struct{ ID uuid.UUID }
	query := tx.Table("users").Select("id")
	if domain == r.domain {
		id, err := federationID(name)
		if err != nil {
			return uuid.Nil, err
		}
		query = query.Where("id = ? AND federation_id IS NULL AND is_active AND deleted_at IS NULL", id)
	} else {
		query = query.Where("federation_id = ?", address)
	}
	err := query.Take(&row).Error
	return row.ID, federationError(err)
}

func federationActor(tx *gorm.DB, id uuid.UUID) error {
	var row struct {
		IsActive     bool
		Email        string
		FederationID *string
	}
	if err := tx.Table("users").Where("id = ? AND deleted_at IS NULL", id).Take(&row).Error; err != nil {
		return federationError(err)
	}
	if row.FederationID != nil {
		return shadowForbidden
	}
	if !row.IsActive || strings.HasSuffix(row.Email, ".violet.invalid") {
		return federationForbidden
	}
	return nil
}

func federationMember(tx *gorm.DB, room, user uuid.UUID, owner bool) error {
	var member model.ChatConversationMember
	err := tx.Where("conversation_id = ? AND user_id = ? AND left_at IS NULL", room, user).Take(&member).Error
	if errors.Is(err, gorm.ErrRecordNotFound) || err == nil && (member.IsSilencedAt(time.Now()) || owner && member.Role != "owner") {
		return federationForbidden
	}
	return err
}

func (r *ChatFederationRepository) CanControl(ctx context.Context, room, actor uuid.UUID, owner bool) error {
	tx := r.db.WithContext(ctx)
	if err := federationActor(tx, actor); err != nil {
		return err
	}
	return federationMember(tx, room, actor, owner)
}

func (r *ChatFederationRepository) Enable(ctx context.Context, id uuid.UUID, in v1.EnableFederationRequest) (v1.Room, error) {
	actor, err := federationID(in.ActorLocalUserID)
	if err != nil {
		return v1.Room{}, err
	}
	var room v1.Room
	err = r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := federationActor(tx, actor); err != nil {
			return err
		}
		var err error
		room, err = withFederationRoom(tx, id, true)
		if err != nil {
			return err
		}
		if room.Kind != v1.RoomKindGroup || in.Role != v1.FederationRoleOwner || in.OwnerDomain != r.domain ||
			!userAddress.MatchString(in.FederationRoomID) || !strings.HasSuffix(in.FederationRoomID, "@"+r.domain) {
			return invalidFederationInput
		}
		if err := federationMember(tx, id, actor, true); err != nil {
			return err
		}
		if room.Federated {
			if room.Role != in.Role || room.FederationRoomID != in.FederationRoomID {
				return federationConflict
			}
			return nil
		}
		if err := tx.Exec("INSERT INTO chat_federation_rooms (room_id, federation_id, owner_domain, role) VALUES (?, ?, ?, 'owner')", id, in.FederationRoomID, r.domain).Error; err != nil {
			return err
		}
		room, err = findFederationRoom(tx, id)
		if err != nil {
			return err
		}
		return emitFederation(tx, room, actor, v1.EventRoomFederated, "", v1.RoomFederatedPayload{FederationRoomID: room.FederationRoomID, Role: room.Role, OwnerDomain: room.OwnerDomain})
	})
	return room, err
}

func (r *ChatFederationRepository) Invite(ctx context.Context, roomID uuid.UUID, in v1.InviteRemoteUserRequest) (v1.InvitationRecord, error) {
	actor, err := federationID(in.ActorLocalUserID)
	if err != nil {
		return v1.InvitationRecord{}, err
	}
	var out v1.InvitationRecord
	err = r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := federationActor(tx, actor); err != nil {
			return err
		}
		room, err := withFederationRoom(tx, roomID, true)
		if err != nil {
			return err
		}
		if !room.Federated || room.Kind != v1.RoomKindGroup || !remoteAddress(in.TargetFederationID, r.domain) || in.TxnID == "" || len(in.TxnID) > 128 {
			return invalidFederationInput
		}
		if err := federationMember(tx, roomID, actor, false); err != nil {
			return err
		}
		result := tx.Exec(`INSERT INTO chat_federation_invitations (id, room_id, actor_id, txn_id, target)
			VALUES (?, ?, ?, ?, ?) ON CONFLICT (room_id, actor_id, txn_id) DO NOTHING`, uuid.New(), roomID, actor, in.TxnID, in.TargetFederationID)
		if result.Error != nil {
			return result.Error
		}
		if err := tx.Table("chat_federation_invitations").Select("id::text AS invitation_id, target AS target_federation_id, txn_id, created_at").
			Where("room_id = ? AND actor_id = ? AND txn_id = ?", roomID, actor, in.TxnID).Take(&out).Error; err != nil {
			return err
		}
		out.LocalRoomID, out.FederationRoomID = room.LocalRoomID, room.FederationRoomID
		if out.TargetFederationID != in.TargetFederationID {
			return federationConflict
		}
		if result.RowsAffected == 0 {
			return nil
		}
		return emitFederation(tx, room, actor, v1.EventRoomInvite, in.TxnID, v1.RoomInvitePayload{InvitationID: out.InvitationID, TargetFederationID: in.TargetFederationID})
	})
	return out, err
}

func (r *ChatFederationRepository) Disable(ctx context.Context, id uuid.UUID, actorID string) (v1.Room, error) {
	var room v1.Room
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		room, err = withFederationRoom(tx, id, false)
		if err != nil {
			return err
		}
		if room.FederationRoomID == "" {
			return federationNotFound
		}
		if actorID != "" {
			actor, err := federationID(actorID)
			if err != nil {
				return err
			}
			if err := federationActor(tx, actor); err != nil {
				return err
			}
			if err := federationMember(tx, id, actor, true); err != nil {
				return err
			}
			if !room.ReadOnly {
				if err := emitFederation(tx, room, actor, v1.EventRoomUnfederated, "", v1.RoomUnfederatedPayload{FederationRoomID: room.FederationRoomID}); err != nil {
					return err
				}
			}
		}
		if err := tx.Exec("UPDATE chat_federation_rooms SET read_only = true WHERE room_id = ?", id).Error; err != nil {
			return err
		}
		room, err = findFederationRoom(tx, id)
		return err
	})
	return room, err
}

func (r *ChatFederationRepository) OpenDM(ctx context.Context, in v1.OpenDirectMessageRequest) (v1.Room, error) {
	actor, err := federationID(in.InitiatorLocalUserID)
	if err != nil {
		return v1.Room{}, err
	}
	var room v1.Room
	err = r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := federationActor(tx, actor); err != nil {
			return err
		}
		if in.TxnID == "" || len(in.TxnID) > 128 || !remoteAddress(in.TargetFederationID, r.domain) ||
			!userAddress.MatchString(in.FederationRoomID) || !strings.HasSuffix(in.FederationRoomID, "@"+r.domain) {
			return invalidFederationInput
		}
		// Kizuna checks bilateral consent before calling this adapter endpoint.
		key := fmt.Sprintf("%s:%s", actor, in.TxnID)
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 179))", key).Error; err != nil {
			return err
		}
		var existing federationRoomRow
		err := roomQuery(tx).Where("f.dm_txn = ?", key).Take(&existing).Error
		if err == nil {
			room = existing.room()
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		peer, err := r.userForAddress(tx, in.TargetFederationID)
		if err != nil {
			return err
		}
		id := uuid.New()
		if err := tx.Create(&model.ChatConversation{ID: id, Kind: "direct", OwnerID: actor}).Error; err != nil {
			return err
		}
		if err := tx.Create(&[]model.ChatConversationMember{{ConversationID: id, UserID: actor, Role: "owner"}, {ConversationID: id, UserID: peer, Role: "member"}}).Error; err != nil {
			return err
		}
		if err := tx.Exec("INSERT INTO chat_federation_rooms (room_id, federation_id, owner_domain, role, dm_txn) VALUES (?, ?, ?, 'owner', ?)", id, in.FederationRoomID, r.domain, key).Error; err != nil {
			return err
		}
		room, err = findFederationRoom(tx, id)
		if err != nil {
			return err
		}
		return emitFederation(tx, room, actor, v1.EventDMOpen, in.TxnID, v1.DMOpenPayload{TargetFederationID: in.TargetFederationID, FederationRoomID: in.FederationRoomID})
	})
	return room, err
}

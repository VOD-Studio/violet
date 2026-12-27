// Package media 提供 emoji/upload 两个模块的 application 层用例。
//
// 两个模块合并到一个包，各自使用独立的 Service 结构体。
package media

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/rs/zerolog/log"
	_ "golang.org/x/image/webp"

	appshared "violet-api/internal/application/shared"
	domainemoji "violet-api/internal/domain/emoji"
	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
)

// ============================================================
// Emoji Service
// ============================================================

// EmojiGroupDTO 表情分组读模型
type EmojiGroupDTO struct {
	ID        int32         `json:"id"`
	Name      string        `json:"name"`
	Source    string        `json:"source"`
	CoverURL  string        `json:"cover_url"`
	SortOrder int           `json:"sort_order"`
	IsEnabled bool          `json:"is_enabled"`
	Type      int           `json:"type"`
	Meta      *EmojiMetaDTO `json:"meta,omitempty"`
	Emojis    []EmojiDTO    `json:"emojis"`
}

// EmojiDTO 表情读模型
type EmojiDTO struct {
	ID          int32         `json:"id"`
	GroupID     int32         `json:"group_id,omitempty"`
	Name        string        `json:"name"`
	URL         string        `json:"url"`
	SourceURL   string        `json:"source_url,omitempty"`
	GifURL      string        `json:"gif_url,omitempty"`
	TextContent string        `json:"text_content,omitempty"`
	SortOrder   int           `json:"sort_order,omitempty"`
	Meta        *EmojiMetaDTO `json:"meta,omitempty"`
	// Token 可直接发进正文的系统表情占位符，形如 [name]
	Token string `json:"token"`
}

// EmojiMetaDTO 表情元数据读模型（alias/size/type/combinable）
type EmojiMetaDTO struct {
	Alias      string `json:"alias,omitempty"`
	Size       int    `json:"size,omitempty"`
	Type       int    `json:"type,omitempty"`
	Combinable bool   `json:"combinable,omitempty"`
}

// 表情图片上传限制
const maxEmojiSize = 10 * 1024 * 1024 // 10MB

var allowedEmojiExts = map[string]bool{
	".jpg": true, ".jpeg": true, ".png": true,
	".gif": true, ".webp": true, ".svg": true,
}

var allowedEmojiTypes = map[string]bool{
	"image/jpeg": true, "image/png": true, "image/gif": true,
	"image/webp": true, "image/svg+xml": true,
}

// extToMIME 扩展名到 MIME 推断
var extToMIME = map[string]string{
	".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
	".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
}

// ReseedRunner 执行 B站表情重新拉取（由 infrastructure/emoji.EmojiSeedService 实现）。
type ReseedRunner interface {
	Reseed(ctx context.Context, cookie string, progress func(domainemoji.RefetchProgress)) error
	// BilibiliCookieDefault 返回启动期注入的 B站 Cookie（来自 env），供后台弹窗预填。
	BilibiliCookieDefault() string
}

// EmojiService 表情用例服务
type EmojiService struct {
	repo        domainemoji.EmojiGroupRepository
	emojiDir    string
	urlPrefix   string
	reseeder    ReseedRunner                   // 重新拉取执行器
	statusStore domainemoji.RefetchStatusStore // 重新拉取任务状态
	mediaRefs   domainupload.ReferenceSyncer
}

// WithMediaRefs 注入权威素材引用同步器，维护表情分组封面与表情图片的本地素材引用。
func (s *EmojiService) WithMediaRefs(syncer domainupload.ReferenceSyncer) *EmojiService {
	s.mediaRefs = syncer
	return s
}

func (s *EmojiService) syncEmojiGroupRef(ctx context.Context, id int32, name, coverURL, derefReason string) {
	if s.mediaRefs == nil || id == 0 {
		return
	}
	if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerEmojiGroup,
		OwnerID:    strconv.FormatInt(int64(id), 10),
		Field:      "cover_url",
		Protection: domainupload.RefProtectionActive,
		OwnerTitle: name,
		OwnerHref:  "/admin/emojis",
	}, domainupload.ReferenceTarget{URLs: []string{coverURL}}, derefReason); err != nil {
		log.Warn().Err(err).Int32("group_id", id).Msg("同步表情分组封面素材引用失败")
	}
}

func (s *EmojiService) syncEmojiRef(ctx context.Context, id int32, name, url, gifURL, derefReason string) {
	if s.mediaRefs == nil || id == 0 {
		return
	}
	if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerEmoji,
		OwnerID:    strconv.FormatInt(int64(id), 10),
		Field:      "url",
		Protection: domainupload.RefProtectionActive,
		OwnerTitle: name,
		OwnerHref:  "/admin/emojis",
	}, domainupload.ReferenceTarget{URLs: []string{url, gifURL}}, derefReason); err != nil {
		log.Warn().Err(err).Int32("emoji_id", id).Msg("同步表情图片素材引用失败")
	}
}

// NewEmojiService 构造表情服务。
//
// emojiDir 为表情文件物理存储目录，urlPrefix 为上传 URL 前缀，二者解耦。
// reseeder/statusStore 用于「重新拉取」功能，可为 nil（禁用该功能）。
func NewEmojiService(
	repo domainemoji.EmojiGroupRepository,
	emojiDir, urlPrefix string,
	reseeder ReseedRunner,
	statusStore domainemoji.RefetchStatusStore,
) *EmojiService {
	return &EmojiService{
		repo: repo, emojiDir: emojiDir, urlPrefix: urlPrefix,
		reseeder: reseeder, statusStore: statusStore,
	}
}

// GetAll 获取所有启用的表情分组（前台）
func (s *EmojiService) GetAll(ctx context.Context) ([]EmojiGroupDTO, error) {
	groups, err := s.repo.FindAll(ctx, true)
	if err != nil {
		return nil, err
	}
	return emojiGroupsToDTOs(groups), nil
}

// GetRenderCatalog 获取渲染已有内容用的表情目录：含停用分组，启用分组排在前面。
// 停用只影响以后能不能选，历史消息里的 [name] 仍要能显示成表情；同名时启用分组优先。
func (s *EmojiService) GetRenderCatalog(ctx context.Context) ([]EmojiGroupDTO, error) {
	groups, err := s.repo.FindAll(ctx, false)
	if err != nil {
		return nil, err
	}
	return emojiGroupsToDTOs(domainemoji.EnabledFirst(groups)), nil
}

// GetAllAdmin 获取所有表情分组（后台，含禁用）
func (s *EmojiService) GetAllAdmin(ctx context.Context) ([]EmojiGroupDTO, error) {
	groups, err := s.repo.FindAll(ctx, false)
	if err != nil {
		return nil, err
	}
	return emojiGroupsToDTOs(groups), nil
}

// GetGroupByName 按名称获取分组（含表情）
func (s *EmojiService) GetGroupByName(ctx context.Context, name string) (EmojiGroupDTO, error) {
	g, err := s.repo.FindByName(ctx, name)
	if err != nil {
		return EmojiGroupDTO{}, err
	}
	return emojiGroupToDTO(g), nil
}

// CreateGroupInput 创建分组入参
type CreateGroupInput struct {
	Name      string
	Source    string
	CoverURL  string
	SortOrder int
	IsEnabled bool
	Type      int
	Meta      *EmojiMetaDTO
}

// CreateGroup 创建表情分组
func (s *EmojiService) CreateGroup(ctx context.Context, in CreateGroupInput) (int32, error) {
	exists, err := s.repo.ExistsByName(ctx, in.Name, 0)
	if err != nil {
		return 0, err
	}
	if exists {
		return 0, domainemoji.ErrNameExists
	}
	g, err := domainemoji.NewEmojiGroup(0, in.Name, in.Source)
	if err != nil {
		return 0, err
	}
	g.SetCoverURL(in.CoverURL)
	g.SetSortOrder(in.SortOrder)
	g.SetGroupType(domainemoji.GroupType(in.Type))
	if in.Meta != nil {
		g.SetMeta(metaDTOToDomain(in.Meta))
	}
	if !in.IsEnabled {
		g.SetEnabled(false)
	}
	id, err := s.repo.Save(ctx, g)
	if err != nil {
		return 0, err
	}
	s.syncEmojiGroupRef(ctx, id, g.Name(), g.CoverURL(), "创建表情分组")
	return id, nil
}

// UpdateGroupInput 更新分组入参（指针字段表部分更新）
type UpdateGroupInput struct {
	ID        int32
	Name      string
	Source    string
	CoverURL  *string
	SortOrder *int
	IsEnabled *bool
	Type      *int
	Meta      *EmojiMetaDTO
}

// UpdateGroup 更新分组
func (s *EmojiService) UpdateGroup(ctx context.Context, in UpdateGroupInput) error {
	g, err := s.repo.FindByID(ctx, in.ID)
	if err != nil {
		return err
	}
	if in.Name != "" && in.Name != g.Name() {
		exists, err := s.repo.ExistsByName(ctx, in.Name, in.ID)
		if err != nil {
			return err
		}
		if exists {
			return domainemoji.ErrNameExists
		}
		g.SetName(in.Name)
	}
	if in.Source != "" {
		g.SetSource(in.Source)
	}
	if in.CoverURL != nil {
		g.SetCoverURL(*in.CoverURL)
	}
	if in.SortOrder != nil {
		g.SetSortOrder(*in.SortOrder)
	}
	if in.IsEnabled != nil {
		g.SetEnabled(*in.IsEnabled)
	}
	if in.Type != nil {
		g.SetGroupType(domainemoji.GroupType(*in.Type))
	}
	if in.Meta != nil {
		m := metaDTOToDomain(in.Meta)
		// 尺寸只由 SetGroupSize 修改（它会同步组内每个表情）；这里沿用分组当前档位，
		// 避免编辑表单拿着过期的尺寸写回，造成分组档位与表情尺寸不一致。
		g.SetMeta(domainemoji.ReconstructEmojiMeta(m.Alias(), g.Meta().Size(), m.Type()).WithCombinable(m.Combinable()))
	}
	if _, err = s.repo.Save(ctx, g); err != nil {
		return err
	}
	s.syncEmojiGroupRef(ctx, g.ID(), g.Name(), g.CoverURL(), "更新表情分组")
	return nil
}

// SetGroupSize 切换整个分组的尺寸档位（小表情 / 贴纸），并同步到组内每个图片表情。
// 渲染按单个表情的尺寸取值，所以只改分组 meta 不会生效；颜文字没有尺寸，保持不动。
func (s *EmojiService) SetGroupSize(ctx context.Context, id int32, size int) error {
	target := domainemoji.EmojiSize(size)
	if target != domainemoji.SizeSmall && target != domainemoji.SizeLarge {
		return shared.BadRequest("尺寸只能是小表情（1）或贴纸（2）")
	}
	g, err := s.repo.FindByID(ctx, id)
	if err != nil {
		return err
	}
	gm := g.Meta()
	g.SetMeta(domainemoji.ReconstructEmojiMeta(gm.Alias(), target, gm.Type()).WithCombinable(gm.Combinable()))
	var changed []domainemoji.Emoji
	if g.GroupType() != domainemoji.GroupTypeText {
		emojis, err := s.repo.FindEmojisByGroup(ctx, id)
		if err != nil {
			return err
		}
		for _, e := range emojis {
			m := e.Meta()
			if m.Type() == domainemoji.TypeText || m.Size() == target {
				continue
			}
			e.SetMeta(domainemoji.ReconstructEmojiMeta(m.Alias(), target, m.Type()).WithCombinable(m.Combinable()))
			changed = append(changed, e)
		}
	}
	// 分组与表情同一事务提交：任一步失败都回滚，不会留下档位混杂的包。
	return s.repo.SaveGroupWithEmojis(ctx, g, changed)
}

// SetEnabled 启用/禁用分组
func (s *EmojiService) SetEnabled(ctx context.Context, id int32, enabled bool) error {
	return s.repo.UpdateEnabled(ctx, id, enabled)
}

// BatchUpdateEnabled 批量启用/禁用分组
func (s *EmojiService) BatchUpdateEnabled(ctx context.Context, ids []int32, enabled bool) (int64, error) {
	if len(ids) == 0 {
		return 0, shared.BadRequest("分组 ID 列表不能为空")
	}
	return s.repo.BatchUpdateEnabled(ctx, ids, enabled)
}

// DeleteGroup 删除分组
func (s *EmojiService) DeleteGroup(ctx context.Context, id int32) error {
	emojis, _ := s.repo.FindEmojisByGroup(ctx, id)
	if err := s.repo.Delete(ctx, id); err != nil {
		return err
	}
	if s.mediaRefs != nil {
		_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerEmojiGroup, strconv.FormatInt(int64(id), 10), "删除表情分组")
		for _, e := range emojis {
			_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerEmoji, strconv.FormatInt(int64(e.ID()), 10), "删除表情分组")
		}
	}
	return nil
}

// ListEmojisByGroup 列出分组内表情
func (s *EmojiService) ListEmojisByGroup(ctx context.Context, groupID int32) ([]EmojiDTO, error) {
	emojis, err := s.repo.FindEmojisByGroup(ctx, groupID)
	if err != nil {
		return nil, err
	}
	dtos := make([]EmojiDTO, 0, len(emojis))
	for _, e := range emojis {
		dtos = append(dtos, emojiToDTO(e))
	}
	return dtos, nil
}

// CreateEmojiInput 创建表情入参
type CreateEmojiInput struct {
	GroupID     int32
	Name        string
	URL         string
	TextContent string
	GifURL      string
	SourceURL   string
	SortOrder   int
	Meta        *EmojiMetaDTO
}

// CreateEmoji 在分组内创建表情
func (s *EmojiService) CreateEmoji(ctx context.Context, in CreateEmojiInput) (int32, error) {
	if in.Name == "" {
		return 0, shared.BadRequest("表情名称不能为空")
	}
	// 校验分组存在
	if _, err := s.repo.FindByID(ctx, in.GroupID); err != nil {
		return 0, err
	}
	e := domainemoji.NewEmoji(0, in.GroupID, in.Name, in.URL)
	e.Update(in.Name, in.URL, in.TextContent, in.GifURL, in.SourceURL, in.SortOrder)
	e.SetMeta(metaDTOToDomain(in.Meta))
	id, err := s.repo.SaveEmoji(ctx, e)
	if err != nil {
		return 0, err
	}
	s.syncEmojiRef(ctx, id, e.Name(), e.URL(), e.GifURL(), "创建表情")
	return id, nil
}

// UpdateEmojiInput 更新表情入参
type UpdateEmojiInput struct {
	ID          int32
	Name        string
	URL         string
	TextContent string
	GifURL      string
	SourceURL   string
	SortOrder   int
	Meta        *EmojiMetaDTO
}

// ErrEmojiNameLocked 表情短码创建后不可修改。
var ErrEmojiNameLocked = shared.BadRequest("表情短码已经写进历史内容，不能改名；需要新短码请新建表情")

// UpdateEmoji 更新表情
func (s *EmojiService) UpdateEmoji(ctx context.Context, in UpdateEmojiInput) error {
	e, err := s.repo.FindEmojiByID(ctx, in.ID)
	if err != nil {
		return err
	}
	// 短码 [name] 已经写进文章、评论和聊天的正文，改名会让旧内容里的表情变回文字，
	// 所以名称创建后不能改；需要新短码就新建一个表情。
	if in.Name != "" && in.Name != e.Name() {
		return ErrEmojiNameLocked
	}
	e.Update(e.Name(), in.URL, in.TextContent, in.GifURL, in.SourceURL, in.SortOrder)
	// meta 区分省略与清空：nil（请求体省略 meta 键）保持原值，非 nil（含空对象）按值设置
	if in.Meta != nil {
		e.SetMeta(metaDTOToDomain(in.Meta))
	}
	if _, err = s.repo.SaveEmoji(ctx, e); err != nil {
		return err
	}
	s.syncEmojiRef(ctx, e.ID(), e.Name(), e.URL(), e.GifURL(), "更新表情")
	return nil
}

// metaDTOToDomain 将输入 DTO 转为 domain EmojiMeta。空对象对应清空为零值 meta。
func metaDTOToDomain(m *EmojiMetaDTO) domainemoji.EmojiMeta {
	return domainemoji.ReconstructEmojiMeta(
		m.Alias, domainemoji.EmojiSize(m.Size), domainemoji.EmojiType(m.Type),
	).WithCombinable(m.Combinable)
}

// DeleteEmoji 删除表情
func (s *EmojiService) DeleteEmoji(ctx context.Context, id int32) error {
	if err := s.repo.DeleteEmoji(ctx, id); err != nil {
		return err
	}
	if s.mediaRefs != nil {
		_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerEmoji, strconv.FormatInt(int64(id), 10), "删除表情")
	}
	return nil
}

// Refetch 异步触发 B站表情重新拉取。立即返回当前状态(running)。
// 已有任务运行返回 shared.Conflict（→ 409）。
// cookie 由调用方传入（来自后台弹窗），覆盖启动期 env 配置。
func (s *EmojiService) Refetch(ctx context.Context, cookie string) (*domainemoji.RefetchStatus, error) {
	if s.reseeder == nil || s.statusStore == nil {
		return nil, shared.BadRequest("重新拉取功能未配置")
	}
	if strings.TrimSpace(cookie) == "" {
		return nil, shared.BadRequest("请提供 B站 Cookie")
	}
	if err := s.statusStore.Acquire(ctx); err != nil {
		return nil, err
	}
	// 异步执行，不继承请求 ctx（请求结束后任务继续）
	go func() {
		progress := func(p domainemoji.RefetchProgress) {
			if err := s.statusStore.SetProgress(context.Background(), p); err != nil {
				log.Warn().Err(err).Msg("上报重新拉取进度失败")
			}
		}
		if err := s.reseeder.Reseed(context.Background(), cookie, progress); err != nil {
			log.Error().Err(err).Msg("重新拉取失败")
			_ = s.statusStore.SetFailed(context.Background(), err.Error())
			return
		}
		_ = s.statusStore.SetDone(context.Background())
	}()
	return s.statusStore.Get(ctx)
}

// GetBilibiliCookieDefault 返回启动期注入的 B站 Cookie（env 配置），供后台弹窗预填。
func (s *EmojiService) GetBilibiliCookieDefault() string {
	if s.reseeder == nil {
		return ""
	}
	return s.reseeder.BilibiliCookieDefault()
}

// GetRefetchStatus 读取重新拉取任务状态（供前端轮询）。
func (s *EmojiService) GetRefetchStatus(ctx context.Context) (*domainemoji.RefetchStatus, error) {
	if s.statusStore == nil {
		return &domainemoji.RefetchStatus{State: domainemoji.RefetchStateIdle}, nil
	}
	return s.statusStore.Get(ctx)
}

// EmojiUploadResult 表情上传结果
type EmojiUploadResult struct {
	URL      string `json:"url"`
	Filename string `json:"filename"`
	Size     int64  `json:"size"`
	MimeType string `json:"mime_type"`
}

// UploadEmoji 上传表情文件到 emojiDir，返回可访问 URL
//
// 文件类型校验：扩展名 + MIME 双重校验；尺寸上限 10MB。
// 文件名用 UUID 保证唯一，不落库（仅返回 URL 供后续 CreateEmoji 引用）。
func (s *EmojiService) UploadEmoji(ctx context.Context, filename, mimeType string, size int64, content []byte) (*EmojiUploadResult, error) {
	_ = ctx
	ext := strings.ToLower(filepath.Ext(filename))
	if !allowedEmojiExts[ext] {
		return nil, shared.BadRequest("不支持的表情文件类型")
	}
	finalMIME := mimeType
	if finalMIME == "" {
		finalMIME = extToMIME[ext]
	}
	if finalMIME != "" && !allowedEmojiTypes[finalMIME] {
		return nil, shared.BadRequest("不支持的表情文件类型")
	}
	if size > maxEmojiSize {
		return nil, shared.BadRequest("表情文件过大（上限 10MB）")
	}
	if err := os.MkdirAll(s.emojiDir, 0o755); err != nil {
		return nil, shared.Internal("创建表情目录失败", err)
	}
	newName := uuid.New().String() + ext
	dst := filepath.Join(s.emojiDir, newName)
	if err := os.WriteFile(dst, content, 0o644); err != nil {
		return nil, shared.Internal("保存表情文件失败", err)
	}
	// URL 从 urlPrefix 派生，与物理目录解耦
	url := s.urlPrefix + "emojis/" + newName
	return &EmojiUploadResult{URL: url, Filename: newName, Size: size, MimeType: finalMIME}, nil
}

func emojiGroupToDTO(g *domainemoji.EmojiGroup) EmojiGroupDTO {
	emojis := make([]EmojiDTO, 0, len(g.Emojis()))
	for _, e := range g.Emojis() {
		emojis = append(emojis, emojiToDTO(e))
	}
	return EmojiGroupDTO{
		ID: g.ID(), Name: g.Name(), Source: g.Source(), CoverURL: g.CoverURL(),
		SortOrder: g.SortOrder(), IsEnabled: g.IsEnabled(), Emojis: emojis,
		Type: int(g.GroupType()),
		Meta: metaToDTO(g.Meta()),
	}
}

func emojiGroupsToDTOs(groups []*domainemoji.EmojiGroup) []EmojiGroupDTO {
	dtos := make([]EmojiGroupDTO, 0, len(groups))
	for _, g := range groups {
		dtos = append(dtos, emojiGroupToDTO(g))
	}
	return dtos
}

func emojiToDTO(e domainemoji.Emoji) EmojiDTO {
	dto := EmojiDTO{
		ID: e.ID(), GroupID: e.GroupID(), Name: e.Name(), URL: e.URL(),
		Token:     appshared.EmojiToken(e.Name()),
		SourceURL: e.SourceURL(), GifURL: e.GifURL(),
		TextContent: e.TextContent(), SortOrder: e.SortOrder(),
		Meta: metaToDTO(e.Meta()),
	}
	return dto
}

// metaToDTO 将 domain EmojiMeta 转为 DTO 指针。全空时返回 nil（omitempty 省略）。
func metaToDTO(m domainemoji.EmojiMeta) *EmojiMetaDTO {
	if m.Alias() == "" && m.Size() == 0 && m.Type() == 0 && !m.Combinable() {
		return nil
	}
	return &EmojiMetaDTO{
		Alias: m.Alias(), Size: int(m.Size()), Type: int(m.Type()), Combinable: m.Combinable(),
	}
}

// ============================================================
// Upload Service
// ============================================================

// 文件上传限制
const maxFileSize = 1024 * 1024 * 1024 // 1GB

// allowedUploadTypes 支持的上传文件扩展名→MIME 映射
var allowedUploadTypes = map[string]string{
	".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
	".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
	".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
	".avi": "video/x-msvideo", ".mkv": "video/x-matroska",
	".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg",
	".flac": "audio/flac", ".aac": "audio/aac",
	".pdf": "application/pdf",
	".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".xls": "application/vnd.ms-excel", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".ppt": "application/vnd.ms-powerpoint", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	".zip": "application/zip", ".rar": "application/vnd.rar", ".7z": "application/x-7z-compressed",
	".md": "text/markdown",
}

// FileDTO 文件读模型
type FileDTO struct {
	ID                     string  `json:"id"`
	OwnerID                string  `json:"owner_id"`
	Purpose                string  `json:"purpose"`
	OriginalName           string  `json:"original_name"`
	URL                    string  `json:"url"`
	Size                   int64   `json:"size"`
	MimeType               string  `json:"mime_type"`
	Width                  *int    `json:"width,omitempty"`
	Height                 *int    `json:"height,omitempty"`
	Thumbnail              string  `json:"thumbnail"`
	Status                 string  `json:"status"`
	RefCount               int     `json:"ref_count"`
	RefVerifiedAt          *string `json:"ref_verified_at,omitempty"`
	LastDereferencedAt     *string `json:"last_dereferenced_at,omitempty"`
	LastDereferencedReason string  `json:"last_dereferenced_reason,omitempty"`
	AltText                string  `json:"alt_text"`
	Category               string  `json:"category"`
	CreatedAt              string  `json:"created_at"`
	UpdatedAt              string  `json:"updated_at"`
}

// UploadService 文件上传用例服务
type UploadService struct {
	fileRepo    domainupload.FileRepository
	sessionRepo domainupload.UploadSessionRepository
	refRepo     domainupload.ReferenceRepository
	storage     domainupload.ChunkStorage
	processor   domainupload.ImageProcessor
	chunkDir    string
	uploadDir   string // 上传根目录（缩略图等直写路径用）
	urlPrefix   string // 上传 URL 前缀
}

// WithReferences 注入权威引用仓储，用于删除前原子复核持有来源并返回可定位冲突原因。
func (s *UploadService) WithReferences(refRepo domainupload.ReferenceRepository) *UploadService {
	s.refRepo = refRepo
	return s
}

// NewUploadService 构造上传服务。
// uploadDir 为上传根目录，urlPrefix 为上传 URL 前缀，均用于缩略图等直写场景。
func NewUploadService(fileRepo domainupload.FileRepository, sessionRepo domainupload.UploadSessionRepository, storage domainupload.ChunkStorage, processor domainupload.ImageProcessor, chunkDir, uploadDir, urlPrefix string) *UploadService {
	return &UploadService{
		fileRepo:    fileRepo,
		sessionRepo: sessionRepo,
		storage:     storage,
		processor:   processor,
		chunkDir:    chunkDir,
		uploadDir:   uploadDir,
		urlPrefix:   urlPrefix,
	}
}

// InitSessionInput 初始化上传会话入参
type InitSessionInput struct {
	UserID    string
	FileName  string
	FileSize  int64
	FileHash  string
	MimeType  string
	ChunkSize int
	Purpose   string
	// ClientUploadID 为空时由服务端创建；客户端预先生成时可在初始化返回前取消。
	ClientUploadID string
}

// InitSessionResult 初始化上传会话结果
type InitSessionResult struct {
	Instant        bool   `json:"instant"`
	FileID         string `json:"file_id,omitempty"`
	URL            string `json:"url,omitempty"`
	UploadID       string `json:"upload_id,omitempty"`
	ChunkSize      int    `json:"chunk_size"`
	TotalChunks    int    `json:"total_chunks"`
	UploadedChunks []int  `json:"uploaded_chunks"`
}

// SaveChunk 保存单个分片
func (s *UploadService) SaveChunk(ctx context.Context, uploadID string, index int, data []byte, callerID string) error {
	sid, err := shared.ParseID(uploadID)
	if err != nil {
		return err
	}
	session, err := s.sessionRepo.FindByID(ctx, sid)
	if err != nil {
		return err
	}
	// owner 校验:防越权操作他人上传会话
	cid, err := shared.ParseID(callerID)
	if err != nil {
		return shared.BadRequest("无效的调用者 ID")
	}
	if !session.UserID().Equal(cid) {
		return shared.Forbidden("无权操作他人上传会话")
	}
	if session.Status() != domainupload.SessionActive {
		return domainupload.ErrSessionNotActive
	}
	if index < 0 || index >= session.TotalChunks() {
		return domainupload.ErrChunkIndexInvalid
	}
	if err := s.storage.SaveChunk(session.TmpPath(), index, data); err != nil {
		return shared.Internal("保存分片失败", err)
	}
	if err := s.sessionRepo.AppendChunk(ctx, sid, index); err != nil {
		cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		latest, readErr := s.sessionRepo.FindByID(cleanupCtx, sid)
		if readErr == nil && latest.Status() == domainupload.SessionCancelled {
			_ = s.storage.CleanupDir(session.TmpPath())
		}
		return err
	}
	return nil
}

// MergeResult 合并上传结果
type MergeResult struct {
	FileID    string `json:"file_id"`
	URL       string `json:"url"`
	Thumbnail string `json:"thumbnail,omitempty"`
	Width     int    `json:"width,omitempty"`
	Height    int    `json:"height,omitempty"`
}

// CompleteUpload 合并所有分片为完整文件
func (s *UploadService) CompleteUpload(ctx context.Context, uploadID, userID string) (result *MergeResult, resultErr error) {
	sid, err := shared.ParseID(uploadID)
	if err != nil {
		return nil, err
	}
	uid, err := shared.ParseID(userID)
	if err != nil {
		return nil, err
	}
	session, err := s.sessionRepo.FindByID(ctx, sid)
	if err != nil {
		return nil, err
	}
	// owner 校验:防越权操作他人上传会话
	if !session.UserID().Equal(uid) {
		return nil, shared.Forbidden("无权操作他人上传会话")
	}
	if session.Status() == domainupload.SessionCompleted {
		return s.completedUploadResult(ctx, session)
	}
	// 聊天文件保留原样，不转码也不生成缩略图。
	chatFile := session.Purpose() == domainupload.PurposeChatFile
	processor := s.processor
	if chatFile {
		processor = nil
	} else if processor != nil {
		processor = processor.ForRequest(ctx)
	}
	if session.Status() == domainupload.SessionCancelled {
		return nil, domainupload.ErrSessionCancelled
	}
	if !session.IsComplete() {
		return nil, domainupload.ErrUploadIncomplete
	}
	mergeStarted := false
	defer func() {
		if resultErr == nil {
			return
		}
		restoreCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		// 取消清理临时文件造成的 I/O 失败属于取消；查询失败时保留原始错误。
		latest, err := s.sessionRepo.FindByID(restoreCtx, sid)
		if err == nil && latest.Status() == domainupload.SessionCancelled {
			resultErr = domainupload.ErrSessionCancelled
			return
		}
		if mergeStarted {
			_, _ = s.sessionRepo.UpdateStatus(restoreCtx, sid, domainupload.SessionMerging, domainupload.SessionActive)
		}
	}()
	// CAS：active → merging
	ok, err := s.sessionRepo.UpdateStatus(ctx, sid, domainupload.SessionActive, domainupload.SessionMerging)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, domainupload.ErrSessionNotActive
	}
	mergeStarted = true
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	// 合并分片
	mergedPath := filepath.Join(session.TmpPath(), "merged")
	if err := s.storage.MergeChunks(session.TmpPath(), session.TotalChunks(), mergedPath); err != nil {
		return nil, shared.Internal("合并分片失败", err)
	}

	// 图片校验 + 转码(仅图片走转码;非图片跳过保持兼容)
	srcMime := session.MimeType()
	if chatFile {
		if srcMime, err = checkChatFile(mergedPath, session.FileName()); err != nil {
			return nil, err
		}
	}
	if processor != nil {
		source, err := os.Open(mergedPath)
		if err != nil {
			return nil, shared.Internal("读取合并文件失败", err)
		}
		var header [512]byte
		n, _ := source.Read(header[:])
		source.Close()
		if detected := http.DetectContentType(header[:n]); strings.HasPrefix(detected, "image/") {
			srcMime = detected
		}
	}
	finalMime := srcMime
	finalExt := strings.ToLower(filepath.Ext(session.FileName()))
	if processor != nil && strings.HasPrefix(srcMime, "image/") {
		// 校验失败保留分片供重试，不创建正式文件。
		validMime, err := processor.Validate(mergedPath)
		if err != nil {
			return nil, shared.BadRequest("图片校验失败: " + err.Error())
		}
		srcMime = validMime
		// 转 WebP(GIF/WebP 跳过;JPEG/PNG 仅更小时采用,否则回退)
		result, err := processor.Transcode(mergedPath, filepath.Dir(mergedPath), "transcoded", srcMime)
		if err != nil {
			return nil, shared.Internal("图片转码失败", err)
		}
		mergedPath = result.Path
		finalMime = result.MimeType
		finalExt = result.Ext
	}

	// 最终路径(用转码后的 ext)
	fileUUID := shared.NewID()
	finalPath, fileURL, err := s.storage.BuildPath(session.Purpose(), time.Now(), fileUUID.String(), finalExt)
	if err != nil {
		return nil, shared.BadRequest("非法的上传用途路径: " + err.Error())
	}
	if err := s.storage.EnsureDir(filepath.Dir(finalPath)); err != nil {
		return nil, shared.Internal("创建文件目录失败", err)
	}
	if err := s.storage.Move(mergedPath, finalPath); err != nil {
		return nil, shared.Internal("移动文件失败", err)
	}
	fileSize, err := s.storage.FileSize(finalPath)
	if err != nil {
		fileSize = session.FileSize()
	}

	// 尺寸 + 缩略图(用 processor,若可用)
	width, height := 0, 0
	storageDir := session.Purpose()
	if storageDir == "material" {
		storageDir = filepath.Join(storageDir, mimeToCategory(finalMime))
	}
	var thumbnail string
	if processor != nil {
		if strings.HasPrefix(finalMime, "image/") || strings.HasPrefix(finalMime, "video/") {
			width, height = processor.Dimensions(finalPath, finalMime)
		}
		thumbnail = processor.Thumbnail(finalPath, fileUUID.String(), storageDir, finalMime)
	} else if !chatFile {
		// processor 未注入(如测试)走 storage 兼容路径
		if strings.HasPrefix(finalMime, "image/") {
			width, height = s.storage.ImageDimensions(finalPath)
		}
		thumbnail = s.storage.GenerateThumbnail(finalPath, fileUUID.String(), storageDir, finalMime)
	}
	published := false
	defer func() {
		if published {
			return
		}
		// 提交结果可能不确定，不能删除已发布或暂时无法确认归属的正式文件。
		checkCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		latest, err := s.sessionRepo.FindByID(checkCtx, sid)
		if err != nil && !errors.Is(err, domainupload.ErrSessionNotFound) {
			return
		}
		if latest != nil && latest.Status() == domainupload.SessionCompleted &&
			latest.ResultFileID() != nil && latest.ResultFileID().Equal(fileUUID) {
			return
		}
		s.cleanupUncommittedUpload(finalPath, thumbnail)
	}()

	// File 记录(用转码后的 mime)
	f, err := domainupload.NewFile(fileUUID, uid, session.Purpose(), session.FileName(), finalPath, fileURL, fileSize, finalMime, session.FileHash())
	if err != nil {
		return nil, err
	}
	if width > 0 {
		f.SetDimensions(width, height)
	}
	if thumbnail != "" {
		f.SetThumbnail(thumbnail)
	}
	if err := s.sessionRepo.Complete(ctx, sid, f); err != nil {
		return nil, err
	}
	published = true
	_ = s.storage.CleanupDir(session.TmpPath())

	return &MergeResult{
		FileID: fileUUID.String(), URL: fileURL,
		Thumbnail: thumbnail, Width: width, Height: height,
	}, nil
}

// checkChatFile 核对合并后的实际大小与内容，返回记录用的 MIME。
func checkChatFile(path, name string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", shared.Internal("读取合并文件失败", err)
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return "", shared.Internal("读取合并文件失败", err)
	}
	if info.Size() == 0 || info.Size() > domainupload.MaxChatFileSize {
		return "", shared.BadRequest("文件不能为空或超过 50MB")
	}
	head := make([]byte, domainupload.ChatFileHeadSize)
	n, err := io.ReadFull(file, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return "", shared.Internal("读取合并文件失败", err)
	}
	return domainupload.CheckChatFile(name, head[:n])
}

// GetUploadStatus 查询上传状态（断点续传）
func (s *UploadService) GetUploadStatus(ctx context.Context, uploadID, callerID string) (*InitSessionResult, error) {
	sid, err := shared.ParseID(uploadID)
	if err != nil {
		return nil, err
	}
	session, err := s.sessionRepo.FindByID(ctx, sid)
	if err != nil {
		return nil, err
	}
	// owner 校验:防越权操作他人上传会话
	cid, err := shared.ParseID(callerID)
	if err != nil {
		return nil, shared.BadRequest("无效的调用者 ID")
	}
	return s.uploadSessionResult(ctx, session, cid)
}

// mimeToCategory MIME → 分类目录
func mimeToCategory(mimeType string) string {
	switch {
	case strings.HasPrefix(mimeType, "image/"):
		return "image"
	case strings.HasPrefix(mimeType, "video/"):
		return "video"
	case strings.HasPrefix(mimeType, "audio/"):
		return "audio"
	default:
		return "file"
	}
}

// CheckInstantUpload 秒传检查(仅命中自己上传过的文件)
func (s *UploadService) CheckInstantUpload(ctx context.Context, hash, callerID string) (*FileDTO, bool, error) {
	cid, err := shared.ParseID(callerID)
	if err != nil {
		return nil, false, shared.BadRequest("无效的调用者 ID")
	}
	f, err := s.fileRepo.FindByHash(ctx, hash, cid)
	if err != nil {
		if err == domainupload.ErrFileNotFound {
			return nil, false, nil
		}
		return nil, false, err
	}
	available, err := s.isStoredFileAvailable(ctx, f)
	if err != nil || !available {
		return nil, false, err
	}
	dto := fileToDTO(f)
	return &dto, true, nil
}

func (s *UploadService) isStoredFileAvailable(ctx context.Context, file *domainupload.File) (bool, error) {
	if _, err := s.storage.FileSize(file.Path()); err == nil {
		return true, nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return false, shared.Internal("读取已上传文件失败", err)
	}
	file.MarkFailed()
	if err := s.fileRepo.Save(ctx, file); err != nil {
		return false, err
	}
	return false, nil
}

// ListByOwner 分页列出某用户上传的文件。
func (s *UploadService) ListByOwner(ctx context.Context, ownerID string, in ListFilesInput, q shared.PageQuery) (shared.PageResult[FileDTO], error) {
	oid, err := shared.ParseID(ownerID)
	if err != nil {
		return shared.PageResult[FileDTO]{}, err
	}
	filter := in.toFilter()
	filter.OwnerID = &oid
	return s.listPage(ctx, filter, q)
}

// DeleteFile 后台删除文件（原子检查引用与状态，无引用时进入软删延迟清理态）。
func (s *UploadService) DeleteFile(ctx context.Context, id string) error {
	return s.deleteFile(ctx, id, nil)
}

// DeleteFileForOwner 普通用户删除本人上传的文件（校验归属并原子检查引用）。
func (s *UploadService) DeleteFileForOwner(ctx context.Context, id, callerID string) error {
	cid, err := shared.ParseID(callerID)
	if err != nil {
		return shared.BadRequest("无效的调用者 ID")
	}
	return s.deleteFile(ctx, id, &cid)
}

func (s *UploadService) deleteFile(ctx context.Context, id string, ownerCheck *shared.ID) error {
	fid, err := shared.ParseID(id)
	if err != nil {
		return err
	}
	if s.refRepo != nil {
		_, err := s.refRepo.SoftDeleteIfUnreferenced(ctx, fid, ownerCheck)
		return err
	}
	f, err := s.fileRepo.FindByID(ctx, fid)
	if err != nil {
		return err
	}
	if ownerCheck != nil && !f.OwnerID().Equal(*ownerCheck) {
		return shared.Forbidden("无权删除他人上传的素材")
	}
	if !f.CanPhysicallyDelete() {
		return domainupload.ErrFileInUse
	}
	return s.fileRepo.Delete(ctx, fid)
}

// GetFile 按 ID 获取文件详情（公开，不限 owner）；聊天文件只对会话成员可见，这里视为不存在。
func (s *UploadService) GetFile(ctx context.Context, id string) (*FileDTO, error) {
	fid, err := shared.ParseID(id)
	if err != nil {
		return nil, err
	}
	f, err := s.fileRepo.FindByID(ctx, fid)
	if err != nil {
		return nil, err
	}
	if f.Purpose() == domainupload.PurposeChatFile {
		return nil, domainupload.ErrFileNotFound
	}
	dto := fileToDTO(f)
	return &dto, nil
}

// BatchDeleteFiles 后台批量删除文件（软删除，返回成功数与被引用拦截明细）。
func (s *UploadService) BatchDeleteFiles(ctx context.Context, ids []string) (BatchDeleteResult, error) {
	return s.batchDeleteFiles(ctx, ids, nil)
}

// BatchDeleteFilesForOwner 普通用户批量删除本人文件。
func (s *UploadService) BatchDeleteFilesForOwner(ctx context.Context, ids []string, callerID string) (BatchDeleteResult, error) {
	cid, err := shared.ParseID(callerID)
	if err != nil {
		return BatchDeleteResult{}, shared.BadRequest("无效的调用者 ID")
	}
	return s.batchDeleteFiles(ctx, ids, &cid)
}

func (s *UploadService) batchDeleteFiles(ctx context.Context, ids []string, ownerCheck *shared.ID) (BatchDeleteResult, error) {
	if len(ids) == 0 {
		return BatchDeleteResult{}, shared.BadRequest("文件 ID 列表不能为空")
	}
	res := BatchDeleteResult{
		Blocked: make([]DeleteBlockedItemDTO, 0),
	}
	for _, idStr := range ids {
		fid, err := shared.ParseID(idStr)
		if err != nil {
			res.Skipped++
			continue
		}
		if s.refRepo != nil {
			blocked, derr := s.refRepo.SoftDeleteIfUnreferenced(ctx, fid, ownerCheck)
			if derr == nil {
				res.Deleted++
				continue
			}
			res.Skipped++
			if blocked != nil {
				refs := make([]MediaReferenceDTO, 0, len(blocked.References))
				for _, r := range blocked.References {
					refs = append(refs, mediaRefToDTO(r))
				}
				res.Blocked = append(res.Blocked, DeleteBlockedItemDTO{
					FileID:       blocked.FileID.String(),
					OriginalName: blocked.OriginalName,
					RefCount:     blocked.RefCount,
					Reason:       blocked.Reason,
					References:   refs,
				})
			}
			continue
		}
		f, err := s.fileRepo.FindByID(ctx, fid)
		if err != nil {
			res.Skipped++
			continue
		}
		if ownerCheck != nil && !f.OwnerID().Equal(*ownerCheck) {
			res.Skipped++
			continue
		}
		if !f.CanPhysicallyDelete() {
			res.Skipped++
			res.Blocked = append(res.Blocked, DeleteBlockedItemDTO{
				FileID:       fid.String(),
				OriginalName: f.OriginalName(),
				RefCount:     f.RefCount(),
				Reason:       domainupload.ErrFileInUse.Message,
			})
			continue
		}
		if err := s.fileRepo.Delete(ctx, fid); err == nil {
			res.Deleted++
		} else {
			res.Skipped++
		}
	}
	return res, nil
}

// ListFilesInput 文件列表筛选条件；Owner 由具体用例决定。
type ListFilesInput struct {
	Purpose string // 用途筛选
	// MIME 类型筛选：image / video / audio / file，后端转成前缀查询
	MimeCategory string
	Category     string // 自定义分类筛选
	Keyword      string // 关键词搜索（文件名）
	// Unreferenced 只看确认未引用的文件；需要最近一次引用核对已完整完成
	Unreferenced bool
}

// ListAllFiles 全局分页查询文件列表（后台素材管理，不限 owner）
func (s *UploadService) ListAllFiles(ctx context.Context, in ListFilesInput, q shared.PageQuery) (shared.PageResult[FileDTO], error) {
	filter := in.toFilter()
	if in.Unreferenced {
		auditID, err := s.completeAuditID(ctx)
		if err != nil {
			return shared.PageResult[FileDTO]{}, err
		}
		filter.UnreferencedAudit = &auditID
	}
	return s.listPage(ctx, filter, q)
}

// ErrReferenceAuditIncomplete 没有完整完成的引用核对时，不能断定哪些素材未被引用。
var ErrReferenceAuditIncomplete = shared.Conflict("还没有完整的引用核对，先在「引用与清理」里核对一次")

// completeAuditID 最近一次引用核对必须已完成且没有失败来源，否则引用不明，不按零处理。
func (s *UploadService) completeAuditID(ctx context.Context) (shared.ID, error) {
	if s.refRepo == nil {
		return shared.ID{}, ErrReferenceAuditIncomplete
	}
	audit, err := s.refRepo.LatestAudit(ctx)
	if err != nil {
		return shared.ID{}, err
	}
	if audit == nil || audit.Status != domainupload.AuditStatusCompleted || len(audit.FailedSources) > 0 {
		return shared.ID{}, ErrReferenceAuditIncomplete
	}
	return audit.ID, nil
}

func (in ListFilesInput) toFilter() domainupload.FileListFilter {
	// mimeCategory → mimePrefix 转换
	mimePrefix := ""
	switch in.MimeCategory {
	case "image":
		mimePrefix = "image/"
	case "video":
		mimePrefix = "video/"
	case "audio":
		mimePrefix = "audio/"
	}
	filter := domainupload.FileListFilter{
		Purpose:    in.Purpose,
		Category:   in.Category,
		MimePrefix: mimePrefix,
		Keyword:    in.Keyword,
	}
	if in.MimeCategory == "file" {
		filter.ExcludeMimePrefixes = []string{"image/", "video/", "audio/"}
	}
	return filter
}

// listPage 两者的共享实现：仓储 FindPage → DTO 映射，页码/条数取钳制后的回显值。
func (s *UploadService) listPage(ctx context.Context, filter domainupload.FileListFilter, q shared.PageQuery) (shared.PageResult[FileDTO], error) {
	result, err := s.fileRepo.FindPage(ctx, filter, q)
	if err != nil {
		return shared.PageResult[FileDTO]{}, err
	}
	dtos := make([]FileDTO, 0, len(result.Items))
	for _, f := range result.Items {
		dtos = append(dtos, fileToDTO(f))
	}
	return shared.NewPageResult(shared.PageQuery{Page: result.Page, Limit: result.Limit}, dtos, result.Total), nil
}

// UpdateFileMetadataInput 更新素材元数据入参
type UpdateFileMetadataInput struct {
	ID           string
	AltText      string // 描述/替代文本
	Category     string // 自定义分类
	OriginalName string // 重命名（空则不变）
}

// UpdateFileMetadata 更新素材元数据（描述/分类/文件名）
func (s *UploadService) UpdateFileMetadata(ctx context.Context, in UpdateFileMetadataInput) (FileDTO, error) {
	fid, err := shared.ParseID(in.ID)
	if err != nil {
		return FileDTO{}, err
	}
	f, err := s.fileRepo.FindByID(ctx, fid)
	if err != nil {
		return FileDTO{}, err
	}
	if len(in.AltText) > 500 {
		return FileDTO{}, shared.BadRequest("描述不能超过 500 字符")
	}
	if len(in.Category) > 50 {
		return FileDTO{}, shared.BadRequest("分类不能超过 50 字符")
	}
	f.UpdateMetadata(in.AltText, in.Category, in.OriginalName)
	if err := s.fileRepo.Save(ctx, f); err != nil {
		return FileDTO{}, err
	}
	return fileToDTO(f), nil
}

// UploadThumbnailInput 上传缩略图入参
type UploadThumbnailInput struct {
	FileID   string
	FileName string
	MimeType string
	Content  []byte
}

// UploadThumbnail 为指定文件上传缩略图，返回缩略图 URL
func (s *UploadService) UploadThumbnail(ctx context.Context, in UploadThumbnailInput, callerID string) (string, error) {
	fid, err := shared.ParseID(in.FileID)
	if err != nil {
		return "", err
	}
	f, err := s.fileRepo.FindByID(ctx, fid)
	if err != nil {
		return "", err
	}
	// owner 校验:防越权覆盖他人文件的缩略图
	cid, err := shared.ParseID(callerID)
	if err != nil {
		return "", shared.BadRequest("无效的调用者 ID")
	}
	if !f.OwnerID().Equal(cid) {
		return "", shared.Forbidden("无权操作他人文件")
	}
	if s.processor != nil {
		tmp, err := os.CreateTemp("", "upload-thumbnail-*")
		if err != nil {
			return "", shared.Internal("创建缩略图临时文件失败", err)
		}
		defer os.Remove(tmp.Name())
		if _, err := tmp.Write(in.Content); err != nil {
			tmp.Close()
			return "", err
		}
		if err := tmp.Close(); err != nil {
			return "", err
		}
		if _, err := s.processor.ForRequest(ctx).Validate(tmp.Name()); err != nil {
			return "", shared.BadRequest("缩略图校验失败: " + err.Error())
		}
	}
	// 缩略图存到文件同目录，命名 fileUUID_thumb.<ext>
	ext := strings.ToLower(filepath.Ext(in.FileName))
	thumbName := fid.String() + "_thumb" + ext
	storageDir := f.Purpose()
	thumbPath := filepath.Join(s.uploadDir, storageDir, thumbName)
	if err := s.storage.EnsureDir(filepath.Dir(thumbPath)); err != nil {
		return "", shared.Internal("创建缩略图目录失败", err)
	}
	if err := os.WriteFile(thumbPath, in.Content, 0o644); err != nil {
		return "", shared.Internal("保存缩略图失败", err)
	}
	url := s.urlPrefix + storageDir + "/" + thumbName
	f.SetThumbnail(url)
	if err := s.fileRepo.Save(ctx, f); err != nil {
		return "", err
	}
	return url, nil
}

// ReplaceMediaFileInput 覆盖素材原图入参(套用 UploadThumbnailInput 形状)
type ReplaceMediaFileInput struct {
	FileID   string
	FileName string
	MimeType string
	Content  []byte
}

// ReplaceMediaFile 用裁剪后的新文件覆盖调用者自己上传的素材记录。
//
// 流程:owner 校验 → 写临时文件 → 校验图片 → 转码 WebP → BuildPath/Move
// → 算 SHA-256 → ReplaceStoredFile 更新指针 → Save → 返回 DTO。
//
// 安全:fileHash 更新为新值,避免旧 hash 秒传误命中;旧物理文件保留。
// 仅静态图支持(GIF 转码丢动画且文件不变,覆盖无意义);收到 GIF 返回 BadRequest。
func (s *UploadService) ReplaceMediaFile(ctx context.Context, in ReplaceMediaFileInput, callerID string) (FileDTO, error) {
	processor := s.processor
	if processor != nil {
		processor = processor.ForRequest(ctx)
	}
	fid, err := shared.ParseID(in.FileID)
	if err != nil {
		return FileDTO{}, err
	}
	f, err := s.fileRepo.FindByID(ctx, fid)
	if err != nil {
		return FileDTO{}, err
	}
	cid, err := shared.ParseID(callerID)
	if err != nil {
		return FileDTO{}, shared.BadRequest("无效的调用者 ID")
	}
	if !f.OwnerID().Equal(cid) {
		return FileDTO{}, shared.Forbidden("无权操作他人文件")
	}

	if f.Purpose() == domainupload.PurposeChatFile {
		return FileDTO{}, shared.BadRequest("聊天文件不能覆盖")
	}

	// GIF 不允许覆盖(转码丢动画,且文件字节不变覆盖无意义)
	if in.MimeType == "image/gif" {
		return FileDTO{}, shared.BadRequest("GIF 不支持覆盖原图")
	}

	// 写临时文件供 processor 校验/转码
	tmpDir := filepath.Join(s.uploadDir, ".replace-tmp", fid.String())
	if err := s.storage.EnsureDir(tmpDir); err != nil {
		return FileDTO{}, shared.Internal("创建临时目录失败", err)
	}
	ext := strings.ToLower(filepath.Ext(in.FileName))
	if ext == "" {
		ext = ".jpg"
	}
	tmpPath := filepath.Join(tmpDir, "src"+ext)
	if err := os.WriteFile(tmpPath, in.Content, 0o644); err != nil {
		return FileDTO{}, shared.Internal("写入临时文件失败", err)
	}
	defer s.storage.CleanupDir(tmpDir)

	// 校验真实图片 + 拒绝 GIF(sniff 后真 MIME 可能与声明不同)
	srcMime := in.MimeType
	if processor != nil {
		validMime, err := processor.Validate(tmpPath)
		if err != nil {
			return FileDTO{}, shared.BadRequest("图片校验失败: " + err.Error())
		}
		if validMime == "image/gif" {
			return FileDTO{}, shared.BadRequest("GIF 不支持覆盖原图")
		}
		srcMime = validMime
		// 转码 WebP(GIF 已挡,JPEG/PNG 仅更小时采用)
		result, err := processor.Transcode(tmpPath, tmpDir, "replaced", srcMime)
		if err != nil {
			return FileDTO{}, shared.Internal("图片转码失败", err)
		}
		tmpPath = result.Path
		srcMime = result.MimeType
		ext = result.Ext
	}

	// 最终路径(date 分段,新 fileUUID 避免与旧文件同名)
	fileUUID := shared.NewID()
	finalPath, fileURL, err := s.storage.BuildPath(f.Purpose(), time.Now(), fileUUID.String(), ext)
	if err != nil {
		return FileDTO{}, shared.BadRequest("非法的上传用途路径: " + err.Error())
	}
	if err := s.storage.EnsureDir(filepath.Dir(finalPath)); err != nil {
		return FileDTO{}, shared.Internal("创建文件目录失败", err)
	}
	if err := s.storage.Move(tmpPath, finalPath); err != nil {
		return FileDTO{}, shared.Internal("移动文件失败", err)
	}
	fileSize, err := s.storage.FileSize(finalPath)
	if err != nil {
		fileSize = int64(len(in.Content))
	}

	// 尺寸 + 缩略图
	width, height := 0, 0
	storageDir := f.Purpose()
	if storageDir == "material" {
		storageDir = filepath.Join(storageDir, mimeToCategory(srcMime))
	}
	var thumbnail string
	if processor != nil {
		width, height = processor.Dimensions(finalPath, srcMime)
		thumbnail = processor.Thumbnail(finalPath, fileUUID.String(), storageDir, srcMime)
	} else {
		width, height = s.storage.ImageDimensions(finalPath)
		thumbnail = s.storage.GenerateThumbnail(finalPath, fileUUID.String(), storageDir, srcMime)
	}

	// SHA-256(无现成 helper,inline)
	sum := sha256.Sum256(in.Content)
	newHash := hex.EncodeToString(sum[:])

	// 更新实体指针
	var w, h *int
	if width > 0 {
		ww, hh := width, height
		w, h = &ww, &hh
	}
	f.ReplaceStoredFile(finalPath, fileURL, fileSize, srcMime, newHash, w, h, thumbnail)
	if err := s.fileRepo.Save(ctx, f); err != nil {
		return FileDTO{}, err
	}
	return fileToDTO(f), nil
}

func fileToDTO(f *domainupload.File) FileDTO {
	var refVerifiedAt *string
	if t := f.RefVerifiedAt(); t != nil {
		s := t.Format(time.RFC3339)
		refVerifiedAt = &s
	}
	var lastDerefAt *string
	if t := f.LastDereferencedAt(); t != nil {
		s := t.Format(time.RFC3339)
		lastDerefAt = &s
	}
	return FileDTO{
		ID: f.ID().String(), OwnerID: f.OwnerID().String(),
		Purpose: f.Purpose(), OriginalName: f.OriginalName(),
		URL: f.URL(), Size: f.Size(), MimeType: f.MimeType(),
		Width: f.Width(), Height: f.Height(),
		Thumbnail: f.Thumbnail(), Status: f.Status(),
		RefCount: f.RefCount(), RefVerifiedAt: refVerifiedAt,
		LastDereferencedAt:     lastDerefAt,
		LastDereferencedReason: f.LastDereferencedReason(),
		AltText:                f.AltText(), Category: f.Category(),
		CreatedAt: f.CreatedAt().Format(time.RFC3339),
		UpdatedAt: f.UpdatedAt().Format(time.RFC3339),
	}
}

// SniffImageExt 按首部 magic bytes 识别图片格式（png/jpg/gif/webp）；
// 未知格式 ok=false。
func SniffImageExt(data []byte) (string, bool) {
	switch {
	case len(data) >= 8 && data[0] == 0x89 && data[1] == 'P' && data[2] == 'N' && data[3] == 'G':
		return "png", true
	case len(data) >= 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff:
		return "jpg", true
	case len(data) >= 6 && (string(data[:6]) == "GIF87a" || string(data[:6]) == "GIF89a"):
		return "gif", true
	case len(data) >= 12 && string(data[0:4]) == "RIFF" && string(data[8:12]) == "WEBP":
		return "webp", true
	default:
		return "", false
	}
}

const (
	maxWholeImagePixels = 20_000_000
	maxBotVoiceSize     = 10 << 20
)

var imageMIMEByExt = map[string]string{
	"png":  "image/png",
	"jpg":  "image/jpeg",
	"gif":  "image/gif",
	"webp": "image/webp",
}

// SaveBotMediaInput 是 bot 整体上传图片的用例入参。
type SaveBotMediaInput struct {
	OwnerID      shared.ID
	OriginalName string
	MIMEType     string
	Data         []byte
}

// BotMediaDTO 是 bot 上传成功后可用于发送图片消息的文件信息。
type BotMediaDTO struct {
	ID       string `json:"id"`
	URL      string `json:"url"`
	MIMEType string `json:"mime_type"`
	Width    int    `json:"width"`  // 像素
	Height   int    `json:"height"` // 像素
	Size     int64  `json:"size"`   // 字节
}

// SaveBotMedia 校验并保存 bot 上传的聊天图片。
func (s *UploadService) SaveBotMedia(ctx context.Context, in SaveBotMediaInput) (BotMediaDTO, error) {
	ext, err := validateBotImage(in)
	if err != nil {
		return BotMediaDTO{}, err
	}
	return s.saveImageDTO(ctx, in.OwnerID, domainupload.PurposeChat, in.OriginalName, ext, in.Data)
}

var voiceExtByMIME = map[string]string{"audio/mpeg": "mp3", "audio/wav": "wav"}

// SaveBotVoice 保存自动账号要发的语音，只支持 mp3 和 wav。同一段声音已经发过时用原来的文件，点播的歌会反复发。
func (s *UploadService) SaveBotVoice(ctx context.Context, in SaveBotMediaInput) (BotMediaDTO, error) {
	ext, ok := voiceExtByMIME[in.MIMEType]
	if !ok || len(in.Data) == 0 || len(in.Data) > maxBotVoiceSize {
		return BotMediaDTO{}, shared.BadRequest("语音须为不超过 10MB 的 mp3 或 wav")
	}
	sum := sha256.Sum256(in.Data)
	old, found, err := s.CheckInstantUpload(ctx, hex.EncodeToString(sum[:]), in.OwnerID.String())
	if err != nil {
		return BotMediaDTO{}, err
	}
	if found && old.Purpose == domainupload.PurposeChat && old.MimeType == in.MIMEType {
		return BotMediaDTO{ID: old.ID, URL: old.URL, MIMEType: old.MimeType, Size: old.Size}, nil
	}
	f, err := s.saveWholeFile(ctx, in.OwnerID, domainupload.PurposeChat, "voice."+ext, in.MIMEType, ext, in.Data, nil)
	if err != nil {
		return BotMediaDTO{}, err
	}
	return BotMediaDTO{ID: f.ID().String(), URL: f.URL(), MIMEType: f.MimeType(), Size: f.Size()}, nil
}

// SaveBotFile 校验并保存自动账号发送的聊天文件，复用聊天文件的类型白名单与独立目录。
func (s *UploadService) SaveBotFile(ctx context.Context, in SaveBotMediaInput) (BotMediaDTO, error) {
	if len(in.Data) == 0 || int64(len(in.Data)) > domainupload.MaxChatFileSize {
		return BotMediaDTO{}, shared.BadRequest("文件不能为空，且不能超过 50MB")
	}
	name := domainupload.CleanFileName(in.OriginalName)
	mimeType, err := domainupload.CheckChatFile(name, in.Data)
	if err != nil {
		return BotMediaDTO{}, err
	}
	ext := strings.TrimPrefix(strings.ToLower(filepath.Ext(name)), ".")
	f, err := s.saveWholeFile(ctx, in.OwnerID, domainupload.PurposeChatFile, name, mimeType, ext, in.Data, nil)
	if err != nil {
		return BotMediaDTO{}, err
	}
	return BotMediaDTO{
		ID:       f.ID().String(),
		URL:      f.URL(),
		MIMEType: f.MimeType(),
		Size:     f.Size(),
	}, nil
}

// SaveBotTweetImage 校验并保存 bot 上传的推文配图（purpose=tweet）。
func (s *UploadService) SaveBotTweetImage(ctx context.Context, in SaveBotMediaInput) (BotMediaDTO, error) {
	ext, err := validateBotImage(in)
	if err != nil {
		return BotMediaDTO{}, err
	}
	return s.saveImageDTO(ctx, in.OwnerID, domainupload.PurposeTweet, in.OriginalName, ext, in.Data)
}

// validateBotImage 按内容嗅探图片格式，并要求声明的 MIME 与之一致。
func validateBotImage(in SaveBotMediaInput) (string, error) {
	ext, ok := SniffImageExt(in.Data)
	if !ok {
		return "", shared.BadRequest("仅支持 png、jpeg、gif、webp 图片")
	}
	if in.MIMEType != imageMIMEByExt[ext] {
		return "", shared.BadRequest("图片 MIME 类型与文件内容不一致")
	}
	return ext, nil
}

// SavePostImageInput 是 MCP 为文章上传配图的用例入参。
type SavePostImageInput struct {
	OwnerID      shared.ID
	OriginalName string
	Data         []byte
}

// SavePostImage 校验并保存文章配图，MIME 以内容嗅探为准。
func (s *UploadService) SavePostImage(ctx context.Context, in SavePostImageInput) (BotMediaDTO, error) {
	ext, ok := SniffImageExt(in.Data)
	if !ok {
		return BotMediaDTO{}, shared.BadRequest("仅支持 png、jpeg、gif、webp 图片")
	}
	return s.saveImageDTO(ctx, in.OwnerID, domainupload.PurposePost, in.OriginalName, ext, in.Data)
}

func (s *UploadService) saveImageDTO(ctx context.Context, ownerID shared.ID, purpose, originalName, ext string, data []byte) (BotMediaDTO, error) {
	originalName = strings.TrimSpace(originalName)
	if originalName == "" {
		originalName = "image." + ext
	}
	f, err := s.saveWholeImage(ctx, ownerID, purpose, originalName, imageMIMEByExt[ext], ext, data)
	if err != nil {
		return BotMediaDTO{}, err
	}
	width, height := 0, 0
	if f.Width() != nil {
		width = *f.Width()
		height = *f.Height()
	}
	return BotMediaDTO{
		ID: f.ID().String(), URL: f.URL(), MIMEType: f.MimeType(),
		Width: width, Height: height, Size: f.Size(),
	}, nil
}

// SaveGeneratedCover 把 AI 生成的封面字节落素材库（purpose=material）。
func (s *UploadService) SaveGeneratedCover(ctx context.Context, ownerID shared.ID, data []byte) (string, error) {
	ext, ok := SniffImageExt(data)
	if !ok || ext == "gif" {
		return "", shared.BadRequest("AI 封面仅支持 png/jpg/webp")
	}
	f, err := s.saveWholeImage(ctx, ownerID, domainupload.PurposeMaterial, "ai-cover."+ext, imageMIMEByExt[ext], ext, data)
	if err != nil {
		return "", err
	}
	return f.URL(), nil
}

func (s *UploadService) saveWholeImage(ctx context.Context, ownerID shared.ID, purpose, originalName, mimeType, ext string, data []byte) (*domainupload.File, error) {
	processor := s.processor
	if processor != nil {
		processor = processor.ForRequest(ctx)
	}
	tmpFile, err := os.CreateTemp("", "image-*."+ext)
	if err != nil {
		return nil, shared.Internal("创建临时文件失败", err)
	}
	tmpPath := tmpFile.Name()
	defer os.Remove(tmpPath)
	if _, err := tmpFile.Write(data); err != nil {
		tmpFile.Close()
		return nil, shared.Internal("写临时文件失败", err)
	}
	if err := tmpFile.Close(); err != nil {
		return nil, shared.Internal("关闭临时文件失败", err)
	}
	tmp, err := os.Open(tmpPath)
	if err != nil {
		return nil, shared.Internal("读取临时图片失败", err)
	}
	config, format, decodeErr := image.DecodeConfig(tmp)
	closeErr := tmp.Close()
	if decodeErr != nil || closeErr != nil || config.Width <= 0 || config.Height <= 0 || int64(config.Width)*int64(config.Height) > maxWholeImagePixels {
		return nil, shared.BadRequest("图片尺寸无效或超过像素上限")
	}
	if format == "jpeg" {
		format = "jpg"
	}
	if format != ext {
		return nil, shared.BadRequest("图片格式与文件内容不一致")
	}
	if processor != nil {
		validMIME, err := processor.Validate(tmpPath)
		if err != nil {
			return nil, shared.BadRequest("图片内容无效: " + err.Error())
		}
		if validMIME != mimeType {
			return nil, shared.BadRequest("图片 MIME 类型与文件内容不一致")
		}
	}

	return s.saveWholeFile(ctx, ownerID, purpose, originalName, mimeType, ext, data, func(f *domainupload.File, path string) {
		f.SetDimensions(config.Width, config.Height)
		if processor != nil {
			if thumbnail := processor.Thumbnail(path, f.ID().String(), purpose, mimeType); thumbnail != "" {
				f.SetThumbnail(thumbnail)
			}
		}
	})
}

// saveWholeFile 落盘并保存文件记录，describe 在保存记录前补充尺寸等信息。
func (s *UploadService) saveWholeFile(ctx context.Context, ownerID shared.ID, purpose, originalName, mimeType, ext string, data []byte, describe func(f *domainupload.File, path string)) (*domainupload.File, error) {
	fileID := shared.NewID()
	finalPath, fileURL, err := s.storage.BuildPath(purpose, time.Now(), fileID.String(), "."+ext)
	if err != nil {
		return nil, shared.BadRequest("非法的存储路径: " + err.Error())
	}
	if err := s.storage.EnsureDir(filepath.Dir(finalPath)); err != nil {
		return nil, shared.Internal("创建目录失败", err)
	}
	if err := os.WriteFile(finalPath, data, 0o644); err != nil {
		return nil, shared.Internal("写入文件失败", err)
	}
	persisted := false
	defer func() {
		if !persisted {
			_ = os.Remove(finalPath)
		}
	}()

	sum := sha256.Sum256(data)
	f, err := domainupload.NewFile(fileID, ownerID, purpose, originalName, finalPath, fileURL, int64(len(data)), mimeType, hex.EncodeToString(sum[:]))
	if err != nil {
		return nil, shared.Internal("创建文件记录失败", err)
	}
	if describe != nil {
		describe(f, finalPath)
	}
	if err := s.fileRepo.Save(ctx, f); err != nil {
		return nil, shared.Internal("保存文件记录失败", err)
	}
	persisted = true
	return f, nil
}

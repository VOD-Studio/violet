package openapi

import (
	"encoding/json"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/stretchr/testify/require"

	"violet-api/internal/version"
)

func TestSpec_BuildsWithoutError(t *testing.T) {
	spec, err := Spec()
	require.NoError(t, err)
	require.NotNil(t, spec)
	require.Equal(t, "3.0.3", spec.OpenAPI)
	require.Equal(t, "Violet API", spec.Info.Title)
	require.Equal(t, version.Version, spec.Info.Version)
	require.Equal(t, "/api/v1", spec.Servers[0].URL)
}

func TestSpec_JSONSerializable(t *testing.T) {
	b, err := JSON()
	require.NoError(t, err)
	require.NotEmpty(t, b)

	var m map[string]any
	require.NoError(t, json.Unmarshal(b, &m))
	require.Equal(t, "3.0.3", m["openapi"])
}

func TestCommonSchemas(t *testing.T) {
	spec, _ := Spec()
	require.Contains(t, spec.Components.Schemas, "MessageResponse")
	require.Contains(t, spec.Components.Schemas, "Pagination")
	require.Contains(t, spec.Components.Schemas, "ErrorResponse")
	require.Contains(t, spec.Components.SecuritySchemes, "cookieAuth")
}

func TestPublicPaths(t *testing.T) {
	spec, _ := Spec()
	for _, p := range []string{
		"/settings", "/github/contributions", "/github/repos",
		"/projects", "/projects/{id}", "/projects/by-slug/{slug}", "/announcements",
		"/emojis", "/emojis/groups/{name}",
	} {
		require.NotNil(t, spec.Paths.Find(p), "missing public path %s", p)
	}
	for _, s := range []string{"PublicSettings", "ProjectDTO", "AnnouncementDTO", "EmojiDTO", "EmojiGroupDTO"} {
		require.Contains(t, spec.Components.Schemas, s, "missing schema %s", s)
	}
}

func TestTweetTimelineOpenAPI(t *testing.T) {
	spec, err := Spec()
	require.NoError(t, err)
	timeline := spec.Paths.Find("/tweets").Get
	require.NotNil(t, timeline.Responses.Status(409))
	require.Contains(t, *timeline.Responses.Status(409).Value.Description, "TWEET_HOT_CURSOR_EXPIRED")
	var sort *openapi3.Parameter
	for _, parameter := range timeline.Parameters {
		if parameter.Value.Name == "sort" {
			sort = parameter.Value
			break
		}
	}
	require.NotNil(t, sort)
	require.Equal(t, []any{"latest", "hot", "images"}, sort.Schema.Value.Enum)
	require.Equal(t, "latest", sort.Schema.Value.Default)

	require.NotNil(t, spec.Paths.Find("/tweets/sidebar").Get)
	sidebar := spec.Components.Schemas["TweetSidebarDTO"].Value
	require.ElementsMatch(t, []string{"authors", "topics", "images"}, sidebar.Required)
	image := spec.Components.Schemas["TweetSidebarImageDTO"].Value
	require.True(t, image.Properties["width"].Value.Nullable)
	require.True(t, image.Properties["height"].Value.Nullable)

	views := spec.Paths.Find("/tweets/{id}/views").Post
	require.Empty(t, views.Security)
	require.True(t, hasParam(views.Parameters, "X-CSRF-Token"))
	require.Nil(t, views.RequestBody)
	require.Contains(t, spec.Components.Schemas["TweetDTO"].Value.Required, "view_count")
	require.Contains(t, spec.Components.Schemas["TweetViewCountDTO"].Value.Required, "view_count")
}

func TestAuthPaths(t *testing.T) {
	spec, _ := Spec()
	for _, p := range []string{
		"/auth/csrf-token", "/auth/register", "/auth/verify-email", "/auth/login",
		"/auth/session", "/auth/forgot-password", "/auth/reset-password",
		"/auth/logout", "/auth/me", "/auth/profile", "/auth/password",
	} {
		require.NotNil(t, spec.Paths.Find(p), "missing auth path %s", p)
	}
	for _, s := range []string{"UserDTO", "LoginResponse", "SessionResponse", "ProfileResponse", "CSRFToken"} {
		require.Contains(t, spec.Components.Schemas, s, "missing schema %s", s)
	}
	// 写操作需带 CSRF 头
	login := spec.Paths.Find("/auth/login").Post
	require.NotNil(t, login)
	require.True(t, hasParam(login.Parameters, "X-CSRF-Token"))
	// logout/me/session 需鉴权
	require.NotEmpty(t, spec.Paths.Find("/auth/logout").Post.Security)
	require.NotEmpty(t, spec.Paths.Find("/auth/me").Get.Security)
	require.NotEmpty(t, spec.Paths.Find("/auth/session").Get.Security)
}

func TestChatPaths(t *testing.T) {
	spec, _ := Spec()
	for _, path := range []string{
		"/chat/conversations",
		"/chat/conversations/{conversationId}",
		"/chat/conversations/{conversationId}/bot-commands",
		"/chat/conversations/{conversationId}/members",
		"/chat/conversations/{conversationId}/messages",
		"/chat/conversations/{conversationId}/read",
		"/chat/conversations/{conversationId}/typing",
		"/chat/events",
		"/chat/unread-count",
		"/chat/push/subscription",
	} {
		require.NotNil(t, spec.Paths.Find(path), "missing chat path %s", path)
	}
	require.Contains(t, spec.Components.Schemas, "ChatEventDTO")
	require.Contains(t, spec.Components.Schemas, "ChatMessageDTO")
	require.Contains(t, spec.Components.Schemas, "ChatMessageReferenceDTO")
	require.Contains(t, spec.Components.Schemas, "ChatSharedTweetDTO")
	require.Contains(t, spec.Components.Schemas["ChatMessageDTO"].Value.Properties, "reply_to")
	require.Contains(t, spec.Components.Schemas["ChatMessageDTO"].Value.Properties, "shared_tweet")
	require.Contains(t, spec.Components.Schemas["ChatSendMessageRequest"].Value.Properties, "reply_to_id")
	require.Contains(t, spec.Components.Schemas["ChatSendMessageRequest"].Value.Properties, "shared_tweet_id")
	send := spec.Paths.Find("/chat/conversations/{conversationId}/messages").Post
	require.NotNil(t, send)
	require.True(t, hasParam(send.Parameters, "Idempotency-Key"))
}
func TestCustomEmojiPaths(t *testing.T) {
	spec, _ := Spec()
	for _, path := range []string{
		"/custom-emojis",
		"/custom-emojis/mine",
		"/custom-emojis/{id}",
		"/custom-emojis/{id}/favorite",
	} {
		require.NotNil(t, spec.Paths.Find(path), "missing custom emoji path %s", path)
	}
	for _, schema := range []string{"CustomEmojiDTO", "CustomEmojiMineDTO", "CustomEmojiCreateRequest", "CustomEmojiRefMap"} {
		require.Contains(t, spec.Components.Schemas, schema, "missing schema %s", schema)
	}
	require.NotNil(t, spec.Paths.Find("/custom-emojis").Post)
	require.True(t, hasParam(spec.Paths.Find("/custom-emojis").Post.Parameters, "X-CSRF-Token"))
}

func TestGalleryPublishingAndPublicPaths(t *testing.T) {
	spec, err := Spec()
	require.NoError(t, err)

	list := spec.Paths.Find("/galleries")
	require.NotNil(t, list)
	require.NotNil(t, list.Get)
	require.Empty(t, list.Get.Security)
	require.True(t, hasParam(list.Get.Parameters, "cursor"))
	require.True(t, hasParam(list.Get.Parameters, "limit"))

	detail := spec.Paths.Find("/galleries/{slug}")
	require.NotNil(t, detail)
	require.NotNil(t, detail.Get)
	require.Empty(t, detail.Get.Security)
	require.True(t, hasParam(detail.Get.Parameters, "slug"))

	publish := spec.Paths.Find("/admin/galleries/{id}/publish")
	require.NotNil(t, publish)
	require.NotNil(t, publish.Post)
	require.NotEmpty(t, publish.Post.Security)
	require.True(t, hasParam(publish.Post.Parameters, "X-CSRF-Token"))
	require.Contains(t, publish.Post.Responses.Map(), "400")
	require.Contains(t, publish.Post.Responses.Map(), "401")
	require.Contains(t, publish.Post.Responses.Map(), "403")
	require.Contains(t, publish.Post.Responses.Map(), "404")
	require.Contains(t, publish.Post.Responses.Map(), "409")

	unpublish := spec.Paths.Find("/admin/galleries/{id}/unpublish")
	require.NotNil(t, unpublish)
	require.NotNil(t, unpublish.Post)
	require.Contains(t, unpublish.Post.Responses.Map(), "409")

	remove := spec.Paths.Find("/admin/galleries/{id}")
	require.NotNil(t, remove)
	require.NotNil(t, remove.Delete)
	require.Contains(t, remove.Delete.Responses.Map(), "204")
	require.Contains(t, remove.Delete.Responses.Map(), "409")

	for _, schema := range []string{"GalleryVersionRequest", "PublicGalleryDTO", "PublicGalleryItemDTO"} {
		require.Contains(t, spec.Components.Schemas, schema)
	}
	request := spec.Components.Schemas["GalleryVersionRequest"].Value
	require.Equal(t, []string{"expected_version"}, request.Required)
	publicFields := spec.Components.Schemas["PublicGalleryDTO"].Value.Properties
	for _, field := range []string{"id", "slug", "title", "summary", "published_at", "items"} {
		require.Contains(t, publicFields, field)
	}
	itemFields := spec.Components.Schemas["PublicGalleryItemDTO"].Value.Properties
	for _, field := range []string{"file_id", "position", "thumbnail", "url", "width", "height", "alt_text", "caption"} {
		require.Contains(t, itemFields, field)
	}
	adminFields := spec.Components.Schemas["GallerySummaryDTO"].Value.Properties
	require.Contains(t, adminFields, "slug")
	require.Contains(t, adminFields, "published_at")
	require.ElementsMatch(t, []any{"draft", "published", "modified", "unpublished"}, adminFields["status"].Value.Enum)
}

// hasParam 检查参数列表是否包含指定名称
func hasParam(params openapi3.Parameters, name string) bool {
	for _, p := range params {
		if p.Value.Name == name {
			return true
		}
	}
	return false
}

func TestTagPaths(t *testing.T) {
	spec, _ := Spec()
	require.NotNil(t, spec.Paths.Find("/tags"))
	require.NotNil(t, spec.Paths.Find("/tags/{id}"))
	require.Contains(t, spec.Components.Schemas, "TagDTO")
}

func TestCommentPaths(t *testing.T) {
	spec, _ := Spec()
	for _, p := range []string{
		"/posts/{postId}/comments", "/comments/{comment_id}/reactions",
		"/comments/{comment_id}/reactions/{emoji_id}", "/comments/reactions/batch",
		"/comments/{id}/approve", "/comments/{id}/spam", "/comments/{id}",
		"/comments/latest",
		"/admin/comments/pending", "/admin/comments/pending/count", "/admin/comments/counts",
		"/admin/comments", "/admin/comments/{id}", "/admin/comments/{id}/reply", "/admin/comments/{id}/blacklist", "/admin/comments/batch-status",
	} {
		require.NotNil(t, spec.Paths.Find(p), "missing comment path %s", p)
	}
	for _, s := range []string{"CommentDTO", "AdminCommentDTO", "AggregatedReaction"} {
		require.Contains(t, spec.Components.Schemas, s, "missing schema %s", s)
	}
	// 删除反应需登录（非管理员）
	require.NotEmpty(t, spec.Paths.Find("/comments/{comment_id}/reactions/{emoji_id}").Delete.Security)
	// 审核接口需管理员
	require.NotEmpty(t, spec.Paths.Find("/comments/{id}/approve").Patch.Security)
}

func TestMediaPaths(t *testing.T) {
	spec, _ := Spec()
	for _, p := range []string{
		"/media/{id}", "/media", "/media/batch-delete",
		"/uploads", "/uploads/{uploadId}/chunks/{index}", "/uploads/{uploadId}/complete",
		"/uploads/{uploadId}", "/uploads/thumbnail", "/uploads/emoji", "/uploads/instant",
	} {
		require.NotNil(t, spec.Paths.Find(p), "missing media path %s", p)
	}
	for _, s := range []string{"FileDTO", "InitSessionResult", "MergeResult", "EmojiUploadResult"} {
		require.Contains(t, spec.Components.Schemas, s, "missing schema %s", s)
	}
	// /media/{id} 公开（无 security）
	require.Empty(t, spec.Paths.Find("/media/{id}").Get.Security)
	// /media 列表需登录
	require.NotEmpty(t, spec.Paths.Find("/media").Get.Security)
	// 分片上传需登录
	require.NotEmpty(t, spec.Paths.Find("/uploads").Post.Security)
}

func TestAdminUserPaths(t *testing.T) {
	spec, _ := Spec()
	for _, p := range []string{
		"/admin/users", "/admin/users/{id}", "/admin/users/{id}/role",
		"/admin/users/{id}/status", "/admin/users/{id}/revoke-sessions", "/admin/users/batch-status", "/admin/users/batch-role",
	} {
		require.NotNil(t, spec.Paths.Find(p), "missing admin user path %s", p)
	}
	require.Contains(t, spec.Components.Schemas, "AdminUserDTO")
	// 全部需管理员
	require.NotEmpty(t, spec.Paths.Find("/admin/users").Get.Security)
}

func TestAdminRBACPaths(t *testing.T) {
	spec, _ := Spec()
	for _, p := range []string{
		"/admin/permissions", "/admin/permissions/{id}",
		"/admin/roles", "/admin/roles/{id}", "/admin/roles/{id}/permissions",
	} {
		require.NotNil(t, spec.Paths.Find(p), "missing rbac path %s", p)
	}
	for _, s := range []string{"RoleDTO", "PermissionDTO", "RoleWithPermissionsDTO"} {
		require.Contains(t, spec.Components.Schemas, s, "missing schema %s", s)
	}
}

func TestAdminStatsAndSettingsPaths(t *testing.T) {
	spec, _ := Spec()
	// 通用设置与四组版本化运行策略分别暴露明确路径。
	for _, p := range []string{
		"/admin/settings/general", "/admin/settings/auth", "/admin/settings/github",
		"/admin/settings/profile", "/admin/settings/about", "/admin/settings/llm",
		"/admin/settings/code-runner", "/admin/settings/rate-limit",
		"/admin/settings/image", "/admin/settings/upload-queue",
		"/uploads/policy", "/code-runner/policy",
		"/admin/logs", "/admin/logs/user/{id}",
	} {
		require.NotNil(t, spec.Paths.Find(p), "missing path %s", p)
	}
	for _, s := range []string{
		"DashboardStats", "ViewTrends",
		"GeneralSettings", "AuthSettings", "GithubSettings", "ProfileSettings",
		"AboutSettings", "LlmSettings", "RuntimeCodeRunnerView",
		"RuntimeRateLimitView", "RuntimeImageView", "RuntimeUploadQueueView",
		"AuditEvent",
	} {
		require.Contains(t, spec.Components.Schemas, s, "missing schema %s", s)
	}
	// AuditEvent 结构化读模型（snake_case 字段）
	ev := spec.Components.Schemas["AuditEvent"].Value.Properties
	require.Contains(t, ev, "Action")
	require.Contains(t, ev, "OccurredAt")
	require.Contains(t, ev, "Changes")
}

func TestAdminAnnouncementPaths(t *testing.T) {
	spec, _ := Spec()
	for _, p := range []string{
		"/admin/announcements", "/admin/announcements/{id}",
	} {
		require.NotNil(t, spec.Paths.Find(p), "missing path %s", p)
	}
	// /admin/announcements/{id} 同时有 GET/PATCH/DELETE
	item := spec.Paths.Find("/admin/announcements/{id}")
	require.NotNil(t, item.Get)
	require.NotNil(t, item.Patch)
	require.NotNil(t, item.Delete)
}

func TestAdminEmojiPaths(t *testing.T) {
	spec, _ := Spec()
	for _, p := range []string{
		"/admin/emojis/groups", "/admin/emojis/groups/{id}",
		"/admin/emojis/groups/{id}/emojis", "/admin/emojis/groups/batch-status",
		"/admin/emojis/{id}",
	} {
		require.NotNil(t, spec.Paths.Find(p), "missing path %s", p)
	}
	// 表情上传已迁移到 /uploads/emoji（multipart），admin 侧不再有 upload 端点
	require.Nil(t, spec.Paths.Find("/admin/emojis/upload"))
	require.Nil(t, spec.Paths.Find("/admin/emojis/emojis/{id}"))
	// /admin/files/* 全部移除：instant 迁至 /uploads/instant，列表/删除收敛到 /admin/media
	require.Nil(t, spec.Paths.Find("/admin/files"))
	require.Nil(t, spec.Paths.Find("/admin/files/instant"))
	require.Nil(t, spec.Paths.Find("/admin/files/{id}"))
}

func TestAllOperationsCount(t *testing.T) {
	spec, _ := Spec()
	count := 0
	for _, item := range spec.Paths.Map() {
		if item.Get != nil {
			count++
		}
		if item.Post != nil {
			count++
		}
		if item.Put != nil {
			count++
		}
		if item.Patch != nil {
			count++
		}
		if item.Delete != nil {
			count++
		}
	}
	t.Logf("registered %d operations across %d paths", count, spec.Paths.Len())
	require.GreaterOrEqual(t, count, 90, "expected at least 90 operations, got %d", count)
}

func TestPostPaths(t *testing.T) {
	spec, _ := Spec()
	for _, p := range []string{
		"/posts", "/posts/{slug}", "/posts/{id}/view", "/posts/filters/tags",
		"/posts/archive", "/posts/archive/{year}",
		"/admin/posts", "/admin/posts/{id}", "/admin/posts/{id}/status",
		"/admin/posts/import-url", "/admin/posts/slugify", "/admin/posts/reorder",
		"/admin/posts/{id}/views",
	} {
		require.NotNil(t, spec.Paths.Find(p), "missing post path %s", p)
	}
	require.Contains(t, spec.Components.Schemas, "PostDTO")

	// 验证同路径多方法合并：/admin/posts/{id} 应同时有 GET/PUT/DELETE
	item := spec.Paths.Find("/admin/posts/{id}")
	require.NotNil(t, item)
	require.NotNil(t, item.Get, "missing GET /admin/posts/{id}")
	require.NotNil(t, item.Put, "missing PUT /admin/posts/{id}")
	require.NotNil(t, item.Delete, "missing DELETE /admin/posts/{id}")

	// IncrementView 返回 204
	view := spec.Paths.Find("/posts/{id}/view").Post
	desc := view.Responses.Status(204).Value.Description
	require.NotNil(t, desc)
	require.Contains(t, *desc, "浏览")

	// 后台接口需鉴权
	require.NotEmpty(t, spec.Paths.Find("/admin/posts").Get.Security)
	require.NotEmpty(t, spec.Paths.Find("/admin/posts/reorder").Post.Security)
	require.Contains(t, spec.Components.Schemas, "ReorderPostsRequest")
	require.NotEmpty(t, spec.Paths.Find("/admin/posts/{id}/views").Get.Security)
	require.Contains(t, spec.Components.Schemas, "PostViewDTO")
}

func TestPublicBrowseContracts(t *testing.T) {
	spec, err := Spec()
	require.NoError(t, err)
	for _, path := range []string{"/posts", "/posts/filters/tags", "/posts/archive", "/posts/archive/{year}", "/series"} {
		operation := spec.Paths.Find(path).Get
		require.NotNil(t, operation)
		require.True(t, hasParam(operation.Parameters, "source"), path)
		require.NotNil(t, operation.Responses.Status(400), path)
		if path != "/posts/filters/tags" {
			require.True(t, hasParam(operation.Parameters, "tag"), path)
		}
		for _, parameter := range operation.Parameters {
			if parameter.Value.Name == "source" {
				require.Equal(t, []any{"", "all", "original", "repost"}, parameter.Value.Schema.Value.Enum)
				require.Equal(t, "all", parameter.Value.Schema.Value.Default)
			}
		}
	}
	tag := spec.Components.Schemas["PublishedTagDTO"].Value
	require.ElementsMatch(t, []string{"slug", "name", "count"}, tag.Required)
	require.Contains(t, spec.Components.Schemas["PostListItemDTO"].Value.Properties, "canonical_url")
}

func TestNotePaths(t *testing.T) {
	spec, _ := Spec()
	for _, p := range []string{
		"/notes", "/notes/{id}",
		"/admin/notes", "/admin/notes/counts", "/admin/notes/{id}", "/admin/notes/{id}/publish",
	} {
		require.NotNil(t, spec.Paths.Find(p), "missing note path %s", p)
	}
	for _, s := range []string{"NoteSaveRequest", "NoteSummaryDTO", "NoteDTO", "PublicNoteDTO"} {
		require.Contains(t, spec.Components.Schemas, s, "missing schema %s", s)
	}
}

func TestPublicationPaths(t *testing.T) {
	spec, err := Spec()
	require.NoError(t, err)
	path := spec.Paths.Find("/publications")
	require.NotNil(t, path)
	require.NotNil(t, path.Get)
	require.Empty(t, path.Get.Security)
	require.Contains(t, spec.Components.Schemas, "PublicationItemDTO")
}

func TestSiteIdentityPath(t *testing.T) {
	spec, err := Spec()
	require.NoError(t, err)
	path := spec.Paths.Find("/site-identity")
	require.NotNil(t, path)
	require.NotNil(t, path.Get)
	require.Empty(t, path.Get.Security)
	for _, schema := range []string{"SiteIdentityDTO", "SiteIdentityHeroDTO", "SiteIdentityHomeDTO", "SiteIdentityLinkDTO"} {
		require.Contains(t, spec.Components.Schemas, schema)
	}
	require.Contains(t, path.Get.Responses.Map(), "304")
}

func TestSiteImpressionPath(t *testing.T) {
	spec, err := Spec()
	require.NoError(t, err)
	path := spec.Paths.Find("/site-impressions")
	require.NotNil(t, path)
	require.NotNil(t, path.Get)
	require.NotNil(t, path.Post)
	require.Empty(t, path.Get.Security)
	require.Empty(t, path.Post.Security)
	require.Contains(t, spec.Components.Schemas, "SiteImpressionStateDTO")
	require.True(t, hasParam(path.Post.Parameters, "X-CSRF-Token"))
	require.Contains(t, path.Post.Responses.Map(), "403")
	require.Contains(t, path.Post.Responses.Map(), "429")
}

func TestBotAvatarPathUsesSelfBoundMultipart(t *testing.T) {
	spec, err := Spec()
	require.NoError(t, err)
	path := spec.Paths.Find("/chat/bot/avatar")
	require.NotNil(t, path)
	require.NotNil(t, path.Post)
	require.NotEmpty(t, path.Post.Security)
	require.False(t, hasParam(path.Post.Parameters, "X-CSRF-Token"))
	schema := path.Post.RequestBody.Value.Content["multipart/form-data"].Schema.Value
	require.Equal(t, []string{"file"}, schema.Required)
	require.Len(t, schema.Properties, 1)
	require.Equal(t, "binary", schema.Properties["file"].Value.Format)
	require.NotNil(t, schema.AdditionalProperties.Has)
	require.False(t, *schema.AdditionalProperties.Has)
	for _, status := range []string{"200", "400", "401", "403", "413", "500"} {
		require.Contains(t, path.Post.Responses.Map(), status)
	}
}

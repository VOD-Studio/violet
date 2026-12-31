package mofubot

import (
	"encoding/json"
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	app "violet-api/internal/application/mofubot"
	domain "violet-api/internal/domain/mofubot"
	"violet-api/internal/openapi"
)

// 新增接口必须先决定是否开放给 MofuBot，因此策略表与 OpenAPI 文档必须完全一致。
func TestPolicyCoversEveryOperation(t *testing.T) {
	policy, err := Policy()
	require.NoError(t, err)
	spec, err := openapi.Spec()
	require.NoError(t, err)
	documented := map[string]bool{}
	for path, item := range spec.Paths.Map() {
		for method := range item.Operations() {
			if method != "HEAD" { // 与同路径的 GET 一致
				documented[method+" "+path] = true
			}
		}
	}
	for key := range documented {
		require.NotEmpty(t, policy[key], "请在 policy.txt 登记 %s 的开放方式", key)
	}
	for key := range policy {
		require.True(t, documented[key], "policy.txt 中的 %s 已不存在", key)
	}
}

func TestPolicyRules(t *testing.T) {
	policy, err := Policy()
	require.NoError(t, err)
	spec, err := openapi.Spec()
	require.NoError(t, err)
	secret := regexp.MustCompile(`password|/token|oauth|system/sql|/restore$.*backups|cookie`)
	for key, access := range policy {
		method, path, _ := strings.Cut(key, " ")
		op := spec.Paths.Value(path).GetOperation(method)
		if access == domain.AccessPublic {
			require.Nil(t, op.Security, "%s 需要登录，不能对访客开放", key)
			require.False(t, strings.HasPrefix(path, "/admin/"), key)
		}
		if method == "DELETE" && access == domain.AccessWrite {
			require.Regexp(t, `reactions|like|favorite`, path, "%s 会删除内容，必须确认", key)
		}
		if secret.MatchString(path) && access != domain.AccessNone {
			require.Contains(t, []string{"GET /admin/oauth/status"}, key, "%s 涉及凭据，不能开放", key)
		}
	}
}

func TestCatalog(t *testing.T) {
	raw, err := openapi.JSON()
	require.NoError(t, err)
	functions, err := Catalog(raw)
	require.NoError(t, err)
	byName := map[string]domain.Function{}
	name := regexp.MustCompile(`^[a-z][a-z0-9_]{1,63}$`)
	for _, f := range functions {
		require.Regexp(t, name, f.Name)
		require.NotEmpty(t, f.Description, f.Name)
		require.NotContains(t, string(f.Parameters), "$ref", f.Name)
		byName[f.Name] = f
	}
	post := byName["get_posts_by_slug"]
	require.Equal(t, domain.AccessPublic, post.Access)
	require.Equal(t, []string{"slug"}, post.PathParams)

	tweet := byName["post_tweets"]
	require.Equal(t, domain.AccessConfirm, tweet.Access)
	require.True(t, tweet.HasBody)
	var schema struct {
		Properties map[string]struct {
			Properties map[string]any `json:"properties"`
		} `json:"properties"`
	}
	require.NoError(t, json.Unmarshal(tweet.Parameters, &schema))
	require.Contains(t, schema.Properties["body"].Properties, "content")
	require.NotContains(t, schema.Properties, "X-CSRF-Token")

	require.True(t, byName["delete_admin_posts_by_id"].Admin)
	require.NotContains(t, byName, "post_auth_login")
	require.Equal(t, domain.AccessPage, byName["open_page"].Access)
	own := toWire(byName["publish_own_tweet"])
	require.True(t, own.Own)
	require.Equal(t, "write", own.Risk, "接入协议要求以 MofuBot 账号执行的功能为 write")
	require.Contains(t, own.Keywords, "动态")
	require.NotContains(t, own.Keywords, "日记", "日记关键词应归属专属的 publish_own_diary")

	ownDiary := toWire(byName["publish_own_diary"])
	require.True(t, ownDiary.Own)
	require.Equal(t, "write", ownDiary.Risk)
	require.Contains(t, ownDiary.Keywords, "日记")
	// 卡片说明里提到的功能必须存在，否则模型找不到编号。
	require.Contains(t, byName, "get_music_songs_search")
}

// 聊天室里的代办按接口的方法和路径找功能，接口改名时要一起改。
func TestLocalRoomFunctionsExist(t *testing.T) {
	raw, err := openapi.JSON()
	require.NoError(t, err)
	functions, err := Catalog(raw)
	require.NoError(t, err)
	found := map[string]bool{}
	for _, f := range functions {
		if f.Delegable() {
			found[f.Method+" "+f.Path] = true
		}
	}
	for _, target := range app.LocalTargets() {
		require.True(t, found[target], target)
	}
}

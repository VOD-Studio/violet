package moderation

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/shared"
)

func TestSnapshot_Evaluate_ObfuscatedMaskAndWhitelist(t *testing.T) {
	terms := []Term{
		{ID: shared.NewID(), Kind: TermKindWord, Pattern: "傻逼", Category: CategoryAbuse, Severity: SeverityMask, Enabled: true, Note: "辱骂词"},
		{ID: shared.NewID(), Kind: TermKindWord, Pattern: "代考", Category: CategoryProhibited, Severity: SeverityBlock, Enabled: true, Note: "作弊"},
		{ID: shared.NewID(), Kind: TermKindWhitelist, Pattern: "现代考古学", Enabled: true},
	}
	snap := NewSnapshot(nil, terms, nil)

	// 夹杂符号 + 零宽字符的轻度词在聊天室被精准打码，不影响周围正文
	res := snap.Evaluate(CheckInput{
		Scene:  SceneChat,
		Fields: map[string]string{"body": "你真是个傻*\u200b逼啊，别吵了"},
	})
	assert.Equal(t, ActionMask, res.Action)
	assert.Equal(t, "你真是个***啊，别吵了", res.Sanitized["body"])
	require.Len(t, res.Hits, 1)
	assert.Equal(t, "word", res.Hits[0].RuleType)

	// 白名单词覆盖的正常短语不误伤
	clean := snap.Evaluate(CheckInput{
		Scene:  SceneComment,
		Fields: map[string]string{"body": "这篇关于现代考古学的文章写得真细致"},
	})
	assert.Equal(t, ActionAllow, clean.Action)
	assert.Empty(t, clean.Hits)

	// 未在白名单内的同子串仍正确拦截
	blocked := snap.Evaluate(CheckInput{
		Scene:  SceneComment,
		Fields: map[string]string{"body": "提供专业代考服务"},
	})
	assert.Equal(t, ActionBlock, blocked.Action)
	require.Len(t, blocked.Hits, 1)
}

func TestSnapshot_Evaluate_LinksRegexAndBlacklist(t *testing.T) {
	terms := BuiltinTerms()
	blacklist := []BlacklistEntry{
		{ID: shared.NewID(), Kind: BlacklistIPHash, Value: "deadbeef12345678", Reason: "历史刷屏", Enabled: true},
		{ID: shared.NewID(), Kind: BlacklistEmailDomain, Value: "spam.test", Reason: "临时垃圾邮箱", Enabled: true},
		{ID: shared.NewID(), Kind: BlacklistLinkDomain, Value: "promo.bad", Reason: "灰产引流站", Enabled: true},
	}
	snap := NewSnapshot(nil, terms, blacklist)

	// 1. 超过外链上限（评论默认上限 2）→ spam
	overLinks := snap.Evaluate(CheckInput{
		Scene: SceneComment,
		Fields: map[string]string{
			"body": "看 https://a.dev 和 https://b.dev 还有 www.c.dev/post",
		},
	})
	assert.Equal(t, ActionSpam, overLinks.Action)
	assert.Equal(t, 3, overLinks.LinkCount)

	// 2. 正则命中引流微信 → spam（评论场景 AdAction=spam）
	regexHit := snap.Evaluate(CheckInput{
		Scene:  SceneComment,
		Fields: map[string]string{"body": "欢迎加微信 abc_12345 领资料"},
	})
	assert.Equal(t, ActionSpam, regexHit.Action)
	require.NotEmpty(t, regexHit.Hits)
	assert.Equal(t, "regex", regexHit.Hits[0].RuleType)

	// 3. 子域名命中外链域名黑名单
	domainHit := snap.Evaluate(CheckInput{
		Scene:  SceneChat,
		Fields: map[string]string{"body": "点这里 https://go.promo.bad/deal"},
	})
	assert.Equal(t, ActionBlock, domainHit.Action)
	require.NotEmpty(t, domainHit.Hits)
	assert.Equal(t, "blacklist", domainHit.Hits[0].RuleType)

	// 4. 邮箱域名与 IP Hash 黑名单
	ipHit := snap.Evaluate(CheckInput{
		Scene:  SceneComment,
		Fields: map[string]string{"body": "正常内容"},
		Actor:  ActorContext{IPHash: "deadbeef12345678", Email: "bot@spam.test"},
	})
	assert.Equal(t, ActionSpam, ipHit.Action)
	assert.Len(t, ipHit.Hits, 2)
}

func TestLinkDomainUsesSameDNSNameForStorageAndLookup(t *testing.T) {
	const name = "library.example"
	entry := BlacklistEntry{Kind: BlacklistLinkDomain, Value: "WWW.Library.Example.", Enabled: true}
	require.NoError(t, entry.NormalizeAndValidate())
	assert.Equal(t, name, entry.Value)

	for _, stored := range []string{name, name + "."} {
		t.Run(stored, func(t *testing.T) {
			// 快照也会直接读到旧数据，不经新建条目的校验。
			entry := BlacklistEntry{Kind: BlacklistLinkDomain, Value: stored, Enabled: true}
			snap := NewSnapshot(nil, nil, []BlacklistEntry{entry})
			for _, tc := range []struct {
				host    string
				matched bool
			}{
				{"library.example", true},
				{"library.example.", true},
				{"catalog.library.example.", true},
				{"otherlibrary.example.", false},
				{"library.example.net.", false},
			} {
				result := snap.Evaluate(CheckInput{Scene: SceneComment, Links: []string{"https://" + tc.host + "/catalog"}})
				if tc.matched {
					require.Len(t, result.Hits, 1, tc.host)
					assert.Equal(t, "blacklist", result.Hits[0].RuleType, tc.host)
					assert.Equal(t, ActionSpam, result.Action, tc.host)
				} else {
					assert.Empty(t, result.Hits, tc.host)
					assert.Equal(t, ActionAllow, result.Action, tc.host)
				}
			}
		})
	}
}

func TestSnapshot_Evaluate_AdminExemptAndTrustBypass(t *testing.T) {
	policy := DefaultScenePolicies()[SceneComment]
	policy.TrustApprovedThreshold = 3
	snap := NewSnapshot([]ScenePolicy{policy}, BuiltinTerms(), nil)

	// 管理员豁免
	exempt := snap.Evaluate(CheckInput{
		Scene:  SceneComment,
		Fields: map[string]string{"body": "测试记录：办证刻章"},
		Actor:  ActorContext{UserID: "u-admin", Exempt: true},
	})
	assert.Equal(t, ActionAllow, exempt.Action)
	assert.True(t, exempt.Exempted)
	assert.Empty(t, exempt.Hits)

	// 登录老用户未命中硬规则 → Trusted=true
	trusted := snap.Evaluate(CheckInput{
		Scene:  SceneComment,
		Fields: map[string]string{"body": "这篇架构拆解非常清晰，学到了"},
		Actor:  ActorContext{UserID: "u-reader", ApprovedCount: 3},
	})
	assert.Equal(t, ActionAllow, trusted.Action)
	assert.True(t, trusted.Trusted)

	// 即使老用户，命中硬规则依然不能走信任免审
	untrustedHit := snap.Evaluate(CheckInput{
		Scene:  SceneComment,
		Fields: map[string]string{"body": "代开发票请联系"},
		Actor:  ActorContext{UserID: "u-reader", ApprovedCount: 10},
	})
	assert.Equal(t, ActionReview, untrustedHit.Action)
	assert.False(t, untrustedHit.Trusted)
}

func TestScenePolicy_ValidateRejectsDisallowedAction(t *testing.T) {
	chatPolicy := DefaultScenePolicies()[SceneChat]
	chatPolicy.SensitiveAction = ActionSpam
	err := chatPolicy.Validate()
	assert.Error(t, err)
	assert.Contains(t, err.Error(), "不适用于当前场景")
}

func TestRegexMaskPreservesSurroundingText(t *testing.T) {
	snap := NewSnapshot(nil, []Term{{
		Kind: TermKindRegex, Category: CategoryCustom, Severity: SeverityMask, Enabled: true,
		Pattern: `编号[0-9]{2}`,
	}}, nil)
	got := snap.Evaluate(CheckInput{Scene: SceneComment, Fields: map[string]string{
		"body": "收件：编号12；另见编号３４。", "author_name": "编辑部",
	}})
	require.Equal(t, ActionMask, got.Action)
	assert.Equal(t, map[string]string{"body": "收件：***；另见***。", "author_name": "编辑部"}, got.Sanitized)
	assert.NotContains(t, got.Reason, "编号")
}

func TestMaskWithoutReplaceableTextCannotAllow(t *testing.T) {
	p := DefaultScenePolicies()[SceneComment]
	p.BlacklistAction = ActionMask
	require.Error(t, p.Validate())
	snap := NewSnapshot([]ScenePolicy{p}, nil, []BlacklistEntry{{
		Kind: BlacklistEmail, Value: "reader@example.test", Enabled: true,
	}})
	decision := snap.Evaluate(CheckInput{Scene: SceneComment, Actor: ActorContext{Email: "reader@example.test"}})
	assert.Equal(t, ActionBlock, decision.Action)
	assert.NotContains(t, decision.Reason, "reader@example.test")

	p = DefaultScenePolicies()[SceneComment]
	p.AdAction, p.MaxLinks = ActionMask, 0
	require.Error(t, p.Validate())
	snap = NewSnapshot([]ScenePolicy{p}, nil, nil)
	decision = snap.Evaluate(CheckInput{Scene: SceneComment, Links: []string{"https://example.test"}})
	assert.Equal(t, ActionBlock, decision.Action)

	snap = NewSnapshot(nil, []Term{{
		Kind: TermKindRegex, Pattern: "^", Category: CategoryCustom, Severity: SeverityMask, Enabled: true,
	}}, nil)
	decision = snap.Evaluate(CheckInput{Scene: SceneComment, Fields: map[string]string{"body": "阅读笔记"}})
	assert.Equal(t, ActionBlock, decision.Action)
}

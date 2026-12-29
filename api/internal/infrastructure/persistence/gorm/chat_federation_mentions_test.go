package gorm

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestRewriteFederationMentions(t *testing.T) {
	localID := uuid.MustParse("11111111-1111-4111-8111-111111111111")
	localID2 := uuid.MustParse("22222222-2222-4222-8222-222222222222")
	shadowID := uuid.MustParse("33333333-3333-4333-8333-333333333333")
	dupID1 := uuid.MustParse("44444444-4444-4444-8444-444444444444")
	dupID2 := uuid.MustParse("55555555-5555-4555-8555-555555555555")

	members := []federationMentionMember{
		{ID: localID, Username: "xunrua", DisplayName: "Mizuki_Miru"},
		{ID: localID2, Username: "mizuki", DisplayName: "Mizuki"},
		{ID: shadowID, Username: "remote_333333333333433383333333", DisplayName: "我为超管", FederationID: "1@lxq.info"},
		{ID: dupID1, Username: "dup_a", DisplayName: "重名用户"},
		{ID: dupID2, Username: "dup_b", DisplayName: "重名用户", FederationID: "9@lxq.info"},
	}

	t.Run("对端发 @显示名 命中本地用户并记录被提及列表", func(t *testing.T) {
		body, mentioned := rewriteFederationMentions("@Mizuki_Miru 测试测试", "xunrua.top", members)
		require.Equal(t, "@(xunrua:"+localID.String()+") 测试测试", body)
		require.Equal(t, []string{localID.String()}, mentioned)
	})

	t.Run("对端发 @1@lxq.info 命中远端影子用户且不加入本地通知列表", func(t *testing.T) {
		body, mentioned := rewriteFederationMentions("@1@lxq.info", "xunrua.top", members)
		require.Equal(t, "@(remote_333333333333433383333333:"+shadowID.String()+")", body)
		require.Empty(t, mentioned)
	})

	t.Run("裸联邦地址后紧跟句末标点时不吞掉标点", func(t *testing.T) {
		body, mentioned := rewriteFederationMentions("看下 @1@lxq.info. 还有 @1@lxq.info...", "xunrua.top", members)
		require.Equal(
			t,
			"看下 @(remote_333333333333433383333333:"+shadowID.String()+"). 还有 @(remote_333333333333433383333333:"+shadowID.String()+")...",
			body,
		)
		require.Empty(t, mentioned)

		raw := "@1@lxq.info.evil 和 @1@lxq.info_extra"
		unchanged, _ := rewriteFederationMentions(raw, "xunrua.top", members)
		require.Equal(t, raw, unchanged)
	})

	t.Run("支持尖括号联邦地址兼容本地 UUID 与远端短 ID", func(t *testing.T) {
		raw := "<@" + localID.String() + "@xunrua.top> 看下 <@1@lxq.info>"
		body, mentioned := rewriteFederationMentions(raw, "xunrua.top", members)
		require.Equal(t, "@(xunrua:"+localID.String()+") 看下 @(remote_333333333333433383333333:"+shadowID.String()+")", body)
		require.Equal(t, []string{localID.String()}, mentioned)
	})

	t.Run("支持中文昵称与大小写不敏感且最长名优先", func(t *testing.T) {
		body, mentioned := rewriteFederationMentions("@我为超管 和 @mizuki_miru 和 @Mizuki", "xunrua.top", members)
		require.Equal(
			t,
			"@(remote_333333333333433383333333:"+shadowID.String()+") 和 @(xunrua:"+localID.String()+") 和 @(mizuki:"+localID2.String()+")",
			body,
		)
		require.Equal(t, []string{localID.String(), localID2.String()}, mentioned)
	})

	t.Run("不误伤普通邮箱、前缀词或重名歧义", func(t *testing.T) {
		raw := "联系 mizuki@lxq.info 或者 foo@1@lxq.info 还有 @Mizuki123 以及 @重名用户"
		body, mentioned := rewriteFederationMentions(raw, "xunrua.top", members)
		require.Equal(t, raw, body)
		require.Empty(t, mentioned)
	})

	t.Run("已移出远端成员的显式联邦地址仍翻译为可读占位符且不触发通知", func(t *testing.T) {
		kickedBotID := uuid.MustParse("66666666-6666-4666-8666-666666666666")
		kickedLocalID := uuid.MustParse("77777777-7777-4777-8777-777777777777")
		withLeft := append(append([]federationMentionMember{}, members...),
			federationMentionMember{
				ID:           kickedBotID,
				Username:     "remote_666666666666466686666666",
				DisplayName:  "小爱同学",
				FederationID: "lxq-bot-01M9HSHGCF6ZEWYEQBBVKKXP5W@lxq.info",
				Left:         true,
			},
			federationMentionMember{
				ID:          kickedLocalID,
				Username:    "former_local",
				DisplayName: "已离开成员",
				Left:        true,
			},
		)

		body, mentioned := rewriteFederationMentions(
			"@lxq-bot-01M9HSHGCF6ZEWYEQBBVKKXP5W@lxq.info 在吗，还有 <@"+kickedLocalID.String()+"@xunrua.top>",
			"xunrua.top",
			withLeft,
		)
		require.Equal(
			t,
			"@(remote_666666666666466686666666:"+kickedBotID.String()+") 在吗，还有 @(former_local:"+kickedLocalID.String()+")",
			body,
		)
		require.Empty(t, mentioned)

		// 纯文本昵称不会误命中已移出成员。
		plain, plainMentioned := rewriteFederationMentions("@小爱同学 @已离开成员", "xunrua.top", withLeft)
		require.Equal(t, "@小爱同学 @已离开成员", plain)
		require.Empty(t, plainMentioned)
	})
}

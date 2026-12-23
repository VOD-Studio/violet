package mofubot

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

type fakeAdmin struct {
	configured bool
	touched    bool
	used       []Model
}

func (f *fakeAdmin) LoginCode(context.Context) (string, error)    { return "c0de", nil }
func (f *fakeAdmin) ChatConfigured(context.Context) (bool, error) { return f.configured, nil }
func (f *fakeAdmin) Untouched(context.Context) (bool, error) {
	return !f.touched && !f.configured, nil
}
func (f *fakeAdmin) UseModel(_ context.Context, m Model) error {
	f.used, f.configured = append(f.used, m), true
	return nil
}

type siteModel Model

func (m siteModel) Model(context.Context) (Model, error) { return Model(m), nil }

func TestAdminReusesTheSiteModelOnce(t *testing.T) {
	client := &fakeAdmin{}
	admin := NewAdmin(client, siteModel{APIKey: "sk", Name: "m"}, "/mofubot")
	ctx := t.Context()
	url, err := admin.LoginURL(ctx)
	require.NoError(t, err)
	require.Equal(t, "/mofubot/admin/#login=c0de", url)

	status, err := admin.Status(ctx)
	require.NoError(t, err)
	require.Equal(t, &AdminStatus{SiteModel: "m"}, status)
	require.NoError(t, admin.UseSiteModel(ctx))
	require.Len(t, client.used, 1)
	require.Error(t, admin.UseSiteModel(ctx), "不能覆盖已有配置")
	require.Len(t, client.used, 1)

	incomplete := NewAdmin(&fakeAdmin{}, siteModel{Name: "m"}, "/mofubot")
	status, err = incomplete.Status(ctx)
	require.NoError(t, err)
	require.Empty(t, status.SiteModel)
	require.Error(t, incomplete.UseSiteModel(ctx))
}

func TestAdminWithoutTokenOnlyOpensTheLoginPage(t *testing.T) {
	admin := NewAdmin(nil, nil, "https://bot.test/")
	url, err := admin.LoginURL(t.Context())
	require.NoError(t, err)
	require.Equal(t, "https://bot.test/admin/", url)
	status, err := admin.Status(t.Context())
	require.NoError(t, err)
	require.Nil(t, status)
	require.Error(t, admin.UseSiteModel(t.Context()))
}

func TestAutoConfigureHandsOverTheSiteModelOnlyOnAFreshInstall(t *testing.T) {
	ctx := t.Context()
	fresh := &fakeAdmin{}
	done, err := NewAdmin(fresh, siteModel{Name: "m"}, "").AutoConfigure(ctx)
	require.NoError(t, err)
	require.False(t, done, "站点还没填密钥时稍后再看")
	require.Empty(t, fresh.used)

	done, err = NewAdmin(fresh, siteModel{APIKey: "sk", Name: "m"}, "").AutoConfigure(ctx)
	require.NoError(t, err)
	require.True(t, done)
	require.Len(t, fresh.used, 1)

	touched := &fakeAdmin{touched: true}
	done, err = NewAdmin(touched, siteModel{APIKey: "sk", Name: "m"}, "").AutoConfigure(ctx)
	require.NoError(t, err)
	require.True(t, done)
	require.Empty(t, touched.used, "管理员改过配置后不能再填上")

	done, err = NewAdmin(nil, nil, "").AutoConfigure(ctx)
	require.NoError(t, err)
	require.True(t, done)
}

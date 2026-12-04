package gorm

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/require"

	appresume "violet-api/internal/application/resume"
	domainresume "violet-api/internal/domain/resume"
	"violet-api/internal/domain/shared"
)

func TestResumePublishedPresentationIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	owner := preseedAuthor(t, db).String()
	const username = "resume-author"
	require.NoError(t, db.Exec("UPDATE users SET username = ? WHERE id = ?", username, owner).Error)
	ctx := context.Background()
	svc := resumeService(db)
	doc := domainresume.DefaultDocument("zh-CN")
	doc.Basics.Name, doc.Basics.SummaryMD, doc.Basics.Phone = "初版", "履历摘要", "13500000000"
	first, err := svc.Create(ctx, appresume.CreateInput{OwnerID: owner, Title: "初版标题", Locale: "zh-CN", TemplateID: "classic-mono", Document: &doc})
	require.NoError(t, err)
	publish := func(d appresume.DetailDTO) appresume.DetailDTO {
		t.Helper()
		published, err := svc.Publish(ctx, appresume.PublishInput{OwnerID: owner, ResumeID: d.ID, ExpectedVersion: d.Version})
		require.NoError(t, err)
		return published
	}
	published := publish(first)
	primary, err := svc.SetPrimary(ctx, appresume.SetPrimaryInput{OwnerID: owner, ResumeID: first.ID, ExpectedVersion: published.Version, Enabled: true})
	require.NoError(t, err)
	_, err = svc.AdminUpdateSettings(ctx, appresume.UpdateAdminSettingsInput{DefaultUsername: new(username)})
	require.NoError(t, err)
	revisions, err := svc.ListRevisions(ctx, owner, first.ID)
	require.NoError(t, err)
	require.Len(t, revisions, 1)
	assertPublished := func(want appresume.DetailDTO) {
		t.Helper()
		public, err := svc.GetSiteDefaultPublic(ctx)
		require.NoError(t, err)
		require.Equal(t, want.Locale, public.Locale)
		require.Equal(t, want.TemplateID, public.TemplateID)
		require.Equal(t, want.ThemeConfig, public.ThemeConfig)
		require.Equal(t, want.Title, public.Title)
		require.Equal(t, want.DraftDoc.Basics.Name, public.Document.Basics.Name)
		require.Empty(t, public.Document.Basics.Phone)
		exported, err := svc.ExportJSON(ctx, owner, first.ID, "published")
		require.NoError(t, err)
		require.Equal(t, want.Locale, exported.Locale)
		require.Equal(t, want.TemplateID, exported.TemplateID)
		require.Equal(t, want.ThemeConfig, exported.ThemeConfig)
		require.Equal(t, want.Title, exported.Title)
		require.Equal(t, want.DraftDoc, exported.Document)
		page, err := svc.AdminListPublic(ctx, want.Title, shared.PageQuery{})
		require.NoError(t, err)
		require.Len(t, page.Items, 1)
		require.Equal(t, want.Locale, page.Items[0].Locale)
		require.Equal(t, want.TemplateID, page.Items[0].TemplateID)
	}
	edit := appresume.SaveInput{OwnerID: owner, ResumeID: first.ID, ExpectedVersion: primary.Version, Title: first.Title, Locale: "en-US", TemplateID: first.TemplateID, ThemeConfig: first.ThemeConfig, DraftDoc: first.DraftDoc}
	languageEdit, err := svc.Save(ctx, edit)
	require.NoError(t, err)
	require.True(t, languageEdit.HasUnpublishedChanges, "仅改语言也需要重新发布")
	edit.ExpectedVersion, edit.Title, edit.TemplateID = languageEdit.Version, "次版标题", "timeline"
	edit.ThemeConfig.PaperSize, edit.DraftDoc.Basics.Name = "Letter", "次版"
	second, err := svc.Save(ctx, edit)
	require.NoError(t, err)
	assertPublished(first)
	draft, err := svc.ExportJSON(ctx, owner, first.ID, "draft")
	require.NoError(t, err)
	require.Equal(t, second.Locale, draft.Locale)
	require.Equal(t, second.ThemeConfig, draft.ThemeConfig)
	require.Equal(t, second.DraftDoc, draft.Document)
	republished := publish(second)
	assertPublished(second)
	restored, err := svc.RestoreRevision(ctx, owner, first.ID, revisions[0].ID, republished.Version)
	require.NoError(t, err)
	require.Equal(t, first.Locale, restored.Locale)
	require.Equal(t, first.TemplateID, restored.TemplateID)
	require.Equal(t, first.ThemeConfig, restored.ThemeConfig)
	require.Equal(t, first.DraftDoc, restored.DraftDoc)
	assertPublished(second)
	publish(restored)
	assertPublished(first)
	require.NoError(t, svc.AdminUnpublish(ctx, first.ID, "下架"))
	_, err = svc.ExportJSON(ctx, owner, first.ID, "published")
	require.ErrorIs(t, err, domainresume.ErrNotPublished)
}

func TestResumeSnapshotMigrationIntegration(t *testing.T) {
	db, migration := setupRoadmapMigrationTest(t, 172)
	owner, resumeID := preseedAuthor(t, db), shared.NewID()
	firstID, latestID := shared.NewID(), shared.NewID()
	legacyDoc := func(name, template, paper string) (string, string) {
		doc := domainresume.DefaultDocument("en-GB")
		doc.Basics.Name, doc.Basics.SummaryMD = name, "履历摘要"
		b, err := json.Marshal(doc)
		require.NoError(t, err)
		theme := domainresume.DefaultThemeConfig()
		theme.PaperSize = paper
		return string(b), domainresume.ContentHash(doc, template, theme)
	}
	first, firstHash := legacyDoc("初版", "airy-grid", "A4")
	latest, latestHash := legacyDoc("已发布", "timeline", "Letter")
	draft, _ := legacyDoc("工作稿", "compact-ats", "A4")
	require.NoError(t, db.Exec(`INSERT INTO resumes
		(id, owner_id, title, locale, template_id, is_primary_public, draft_doc, published_doc, published_at, published_hash)
		VALUES (?, ?, '旧标题', 'en-GB', 'compact-ats', true, ?, ?, now(), ?)`,
		resumeID.UUID(), owner.UUID(), draft, latest, latestHash).Error)
	require.NoError(t, db.Exec(`INSERT INTO resume_revisions
		(id, resume_id, revision_no, template_id, theme_config, doc_snapshot, content_hash) VALUES
		(?, ?, 1, 'airy-grid', '{"paper_size":"A4"}', ?, ?),
		(?, ?, 2, 'timeline', '{"paper_size":"Letter"}', ?, ?)`,
		firstID.UUID(), resumeID.UUID(), first, firstHash, latestID.UUID(), resumeID.UUID(), latest, latestHash).Error)
	require.NoError(t, migration.Migrate(173))
	svc := resumeService(db)
	ctx := context.Background()
	_, err := svc.Save(ctx, appresume.SaveInput{
		OwnerID: owner.String(), ResumeID: resumeID.String(), ExpectedVersion: 1,
		Title: "改稿", Locale: "fr-FR", TemplateID: "soft-band", ThemeConfig: domainresume.DefaultThemeConfig(),
		DraftDoc: domainresume.DefaultDocument("fr-FR"),
	})
	require.NoError(t, err)
	exported, err := svc.ExportJSON(ctx, owner.String(), resumeID.String(), "published")
	require.NoError(t, err)
	require.Equal(t, "旧标题", exported.Title)
	require.Equal(t, "en-GB", exported.Locale)
	require.Equal(t, "timeline", exported.TemplateID)
	require.Equal(t, "Letter", exported.ThemeConfig.PaperSize)
	require.Equal(t, "已发布", exported.Document.Basics.Name)
	restored, err := svc.RestoreRevision(ctx, owner.String(), resumeID.String(), firstID.String(), 2)
	require.NoError(t, err)
	require.Equal(t, "en-GB", restored.Locale)
	require.Equal(t, "旧标题", restored.Title)
	require.Equal(t, "airy-grid", restored.TemplateID)
	require.Equal(t, "初版", restored.DraftDoc.Basics.Name)
	require.NotNil(t, restored.PublishedPresentation)
	require.Equal(t, "timeline", restored.PublishedPresentation.TemplateID)
	require.Equal(t, "已发布", restored.PublishedDoc.Basics.Name)
	latestDraft, err := svc.RestoreRevision(ctx, owner.String(), resumeID.String(), latestID.String(), restored.Version)
	require.NoError(t, err)
	require.False(t, latestDraft.HasUnpublishedChanges, "恢复旧摘要对应的线上版本不应提示再次发布")
	require.Equal(t, latestHash, latestDraft.PublishedHash)
	require.NoError(t, migration.Steps(-1))
	var revisions int
	require.NoError(t, db.Raw(`SELECT count(*) FROM resume_revisions WHERE resume_id = ?`, resumeID.UUID()).Scan(&revisions).Error)
	require.Equal(t, 2, revisions)
}

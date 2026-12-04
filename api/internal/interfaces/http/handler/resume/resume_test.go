package resume

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	appresume "violet-api/internal/application/resume"
	domainresume "violet-api/internal/domain/resume"
)

func TestResumeJSONBodyBoundaries(t *testing.T) {
	const text = `{"title":"work"}`
	for _, tc := range []struct {
		name string
		body string
		want int
	}{
		{"at limit", text, http.StatusOK},
		{"one byte over", text + " ", http.StatusRequestEntityTooLarge},
		{"incomplete JSON", `{"title":`, http.StatusBadRequest},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(tc.body))
			r.ContentLength = -1
			w := httptest.NewRecorder()
			var req cloneRequest
			ok := decodeResumeJSON(w, r, &req, int64(len(text)), "请求体 JSON 格式无效")
			if w.Code != tc.want || ok != (tc.want == http.StatusOK) || (ok && req.Title != "work") {
				t.Fatalf("status=%d decoded=%t title=%q", w.Code, ok, req.Title)
			}
		})
	}
}

func TestResumeWritesRejectExcessContentLength(t *testing.T) {
	h := &Handler{}
	for _, tc := range []struct {
		name    string
		handler http.HandlerFunc
		limit   int64
	}{
		{"create", h.Create, maxDocumentRequestBytes},
		{"save", h.Save, maxDocumentRequestBytes},
		{"import", h.ImportJSON, maxDocumentRequestBytes},
		{"clone", h.Clone, maxCommandRequestBytes},
		{"delete", h.Delete, maxCommandRequestBytes},
		{"publish", h.Publish, maxCommandRequestBytes},
		{"set-primary", h.SetPrimary, maxCommandRequestBytes},
		{"restore", h.RestoreRevision, maxCommandRequestBytes},
		{"update-settings", h.AdminUpdateSettings, maxCommandRequestBytes},
		{"unpublish", h.AdminUnpublish, maxCommandRequestBytes},
	} {
		t.Run(tc.name, func(t *testing.T) {
			// 仅提供请求头验证早期拒绝；不构造超大内容、不使用网络。
			r := httptest.NewRequest(http.MethodPost, "/", http.NoBody)
			r.ContentLength = tc.limit + 1
			w := httptest.NewRecorder()
			tc.handler(w, r)
			if w.Code != http.StatusRequestEntityTooLarge {
				t.Fatalf("status=%d, want 413", w.Code)
			}
		})
	}
}

type recordingDraftService struct {
	resumeService
	doc domainresume.Document
}

func (s *recordingDraftService) Create(_ context.Context, in appresume.CreateInput) (appresume.DetailDTO, error) {
	s.doc = *in.Document
	return appresume.DetailDTO{}, nil
}

func (s *recordingDraftService) Save(_ context.Context, in appresume.SaveInput) (appresume.DetailDTO, error) {
	s.doc = in.DraftDoc
	return appresume.DetailDTO{}, nil
}

func (s *recordingDraftService) ImportJSON(_ context.Context, _ string, in appresume.ExportJSONDTO) (appresume.DetailDTO, error) {
	s.doc = in.Document
	return appresume.DetailDTO{}, nil
}

func TestResumeDocumentEnvelopeFitsAtDomainLimit(t *testing.T) {
	// 以正常的多段项目描述填满 128 KiB 文档。请求信封及导出缩进不计入文档的领域上限。
	sec := domainresume.Section{ID: "projects", Type: "projects", Title: "项目", Visible: true}
	for i := range 11 {
		it := domainresume.SectionItem{ID: fmt.Sprintf("p%d", i), Title: "项目经验", Visible: true}
		if i < 10 {
			it.DescriptionMD = strings.Repeat("文", 4000)
		}
		sec.Items = append(sec.Items, it)
	}
	doc, err := (domainresume.Document{SchemaVersion: 1, Sections: []domainresume.Section{sec}}).NormalizeAndValidate()
	if err != nil {
		t.Fatal(err)
	}
	base, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	remaining := domainresume.MaxDocumentBytes - len(base)
	doc.Sections[0].Items[10].DescriptionMD = strings.Repeat("文", remaining/3) + strings.Repeat("a", remaining%3)
	doc, err = doc.NormalizeAndValidate()
	if err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(doc)
	if err != nil || len(encoded) != domainresume.MaxDocumentBytes {
		t.Fatalf("document length=%d err=%v", len(encoded), err)
	}
	var ver int64 = 3
	svc := &recordingDraftService{}
	h := Handler{service: svc}
	for _, tc := range []struct {
		name    string
		handler http.HandlerFunc
		payload any
		want    int
	}{
		{"create", h.Create, createRequest{Title: "简历", Document: &doc}, http.StatusCreated},
		{"save", h.Save, saveRequest{ExpectedVersion: &ver, DraftDoc: &doc}, http.StatusOK},
		{"import", h.ImportJSON, appresume.ExportJSONDTO{SchemaVersion: 1, Title: "简历", Document: doc}, http.StatusCreated},
	} {
		t.Run(tc.name, func(t *testing.T) {
			body, err := json.MarshalIndent(tc.payload, "", "  ")
			if err != nil {
				t.Fatal(err)
			}
			svc.doc = domainresume.Document{}
			r := httptest.NewRequest(http.MethodPost, "/", bytes.NewReader(body))
			w := httptest.NewRecorder()
			tc.handler(w, r)
			got, err := json.Marshal(svc.doc)
			if err != nil || w.Code != tc.want || !bytes.Equal(got, encoded) {
				t.Fatalf("status=%d document length=%d err=%v", w.Code, len(got), err)
			}
		})
	}
}

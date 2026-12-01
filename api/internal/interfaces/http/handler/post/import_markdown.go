package post

import (
	"encoding/json"
	"io"
	"net/http"
	"reflect"
	"strings"

	apppost "blog-api/internal/application/post"
	"blog-api/internal/domain/shared"
	"blog-api/internal/interfaces/http/response"
)

// 显式 null 与不提供字段不同，例如 slug:null 不得悄悄切换成自动命名。
type importOption[T any] struct{ value *T }

func (o *importOption[T]) UnmarshalJSON(data []byte) error {
	if err := json.Unmarshal(data, &o.value); err != nil {
		return err
	}
	if o.value == nil {
		return &json.UnmarshalTypeError{Value: "null", Type: reflect.TypeFor[T]()}
	}
	return nil
}

// ImportMarkdown 仅处理单个文件的 JSON；不接受状态、作者、计划发布时间等额外字段。
func (h *Handler) ImportMarkdown(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Title        string                 `json:"title"`
		Slug         importOption[string]   `json:"slug"`
		Series       importOption[string]   `json:"series"`
		Tags         importOption[[]string] `json:"tags"`
		CoverImage   importOption[string]   `json:"cover_image"`
		CanonicalURL importOption[string]   `json:"canonical_url"`
		ContentMD    *string                `json:"content_md"`
		ContentHTML  *string                `json:"content_html"`
	}
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil {
		if field, ok := strings.CutPrefix(err.Error(), "json: unknown field "); ok {
			err = shared.BadRequest("导入草稿不接受字段 " + field)
		}
		response.RespondError(w, r, err)
		return
	}
	if _, err := dec.Token(); err != io.EOF {
		response.RespondError(w, r, shared.BadRequest("每次请求只能导入一个 JSON 对象"))
		return
	}
	if req.ContentMD == nil || req.ContentHTML == nil {
		response.RespondError(w, r, shared.BadRequest("须提供字符串 content_md 和 content_html；空正文可传空字符串"))
		return
	}
	in := apppost.MarkdownImportInput{
		Title: req.Title, Slug: req.Slug.value, Series: req.Series.value,
		CoverImage: req.CoverImage.value, CanonicalURL: req.CanonicalURL.value,
		ContentMD: *req.ContentMD, ContentHTML: *req.ContentHTML,
	}
	if req.Tags.value != nil {
		in.Tags = *req.Tags.value
	}
	dto, err := h.importer.Import(r.Context(), in)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

package post

import (
	"encoding/json"
	"errors"
	"net/http"

	apppost "violet-api/internal/application/post"
	"violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
)

// PrepareMarkdownImport 按输入顺序返回每篇的元数据，不读取本地文件、不创建文章。
func (h *Handler) PrepareMarkdownImport(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Files []struct {
			Filename    string `json:"filename"`
			FrontMatter string `json:"front_matter"`
		} `json:"files"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<20))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			response.RespondPayloadTooLarge(w, r, "单批元数据请求不能超过 8 MiB")
			return
		}
		response.RespondError(w, r, shared.BadRequest("元数据请求格式有误："+err.Error()))
		return
	}
	if len(req.Files) < 1 || len(req.Files) > 16 {
		response.RespondError(w, r, shared.BadRequest("单批元数据须有 1–16 份文件"))
		return
	}
	results := make([]apppost.MarkdownMetadata, len(req.Files))
	for i, item := range req.Files {
		results[i] = apppost.ParseMarkdownMetadata(item.Filename, item.FrontMatter)
	}
	response.RespondOK(w, results)
}

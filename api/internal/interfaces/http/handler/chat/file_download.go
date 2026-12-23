package chat

import (
	"mime"
	"net/http"
	"os"
	"path/filepath"

	"github.com/go-chi/chi/v5"

	appchat "violet-api/internal/application/chat"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	"violet-api/internal/interfaces/http/response"
)

// WithUploadDir 设置本站上传目录，文件消息从这里读取附件。
func (h *Handler) WithUploadDir(dir string) *Handler {
	h.uploadDir = dir
	return h
}

// WithFileLinks 启用旧版本跨站站点使用的签名下载链接。
func (h *Handler) WithFileLinks(links *appchat.FileLinks) { h.fileLinks = links }

// DownloadFile 下载文件消息的附件。
func (h *Handler) DownloadFile(w http.ResponseWriter, r *http.Request) {
	viewer, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	h.download(w, r, func(room, message, media domainshared.ID) (*domainupload.File, error) {
		return h.svc.FileForViewer(r.Context(), viewer, room, message, media)
	})
}

// DownloadLinkedFile 凭签名下载跨站消息的附件。
func (h *Handler) DownloadLinkedFile(w http.ResponseWriter, r *http.Request) {
	h.download(w, r, func(room, message, media domainshared.ID) (*domainupload.File, error) {
		if h.fileLinks == nil {
			return nil, domainshared.NotFound("文件")
		}
		return h.svc.FileForLink(r.Context(), h.fileLinks, room, message, media, r.URL.Query().Get("sig"))
	})
}

func (h *Handler) download(w http.ResponseWriter, r *http.Request, find func(room, message, media domainshared.ID) (*domainupload.File, error)) {
	var ids [3]domainshared.ID
	for i, name := range []string{"conversationId", "messageId", "fileId"} {
		id, err := parsePathID(chi.URLParam(r, name))
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		ids[i] = id
	}
	file, err := find(ids[0], ids[1], ids[2])
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	stored, info, err := openUpload(h.uploadDir, file.Path())
	if err != nil {
		response.RespondError(w, r, domainshared.NotFound("文件"))
		return
	}
	defer stored.Close()
	setDownloadHeaders(w.Header(), domainupload.CleanFileName(file.OriginalName()))
	http.ServeContent(w, r, "", info.ModTime(), stored)
}

// setDownloadHeaders 让浏览器只保存、不打开文件，内容类型也不透露，避免网页或 PDF 脚本在本站源下运行。
func setDownloadHeaders(header http.Header, name string) {
	header.Set("Content-Type", appchat.FederationFileMIME)
	header.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	header.Set("Cross-Origin-Resource-Policy", "same-origin")
	header.Set("Referrer-Policy", "no-referrer")
	header.Set("Cache-Control", "private, no-store")
}

// openUpload 打开上传目录内的普通文件，拒绝目录外的路径和指向外部的符号链接。
func openUpload(uploadDir, path string) (*os.File, os.FileInfo, error) {
	rootPath, err := filepath.Abs(uploadDir)
	if err != nil {
		return nil, nil, err
	}
	if path, err = filepath.Abs(path); err != nil {
		return nil, nil, err
	}
	relative, err := filepath.Rel(rootPath, path)
	if err != nil {
		return nil, nil, err
	}
	root, err := os.OpenRoot(rootPath)
	if err != nil {
		return nil, nil, err
	}
	defer root.Close()
	file, err := root.Open(relative)
	if err != nil {
		return nil, nil, err
	}
	info, err := file.Stat()
	if err == nil && !info.Mode().IsRegular() {
		err = os.ErrNotExist
	}
	if err != nil {
		file.Close()
		return nil, nil, err
	}
	return file, info, nil
}

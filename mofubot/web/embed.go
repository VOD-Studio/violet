// Package web 内嵌构建好的聊天窗口与后台页面。
package web

import (
	"embed"
	"io/fs"
)

// dist 由前端构建产生，不提交到仓库。只有占位文件时服务仍能启动，但没有页面。
//
//go:embed all:dist
var dist embed.FS

// Files 返回静态文件，根目录包含 widget.js 与 admin/。
func Files() fs.FS {
	sub, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err)
	}
	return sub
}

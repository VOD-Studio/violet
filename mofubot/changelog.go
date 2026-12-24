// Package mofubot 内嵌随程序发布的更新日志，版本号也以它为准。
package mofubot

import (
	_ "embed"
	"strings"
)

// Changelog 是 CHANGELOG.md 的全文。
//
//go:embed CHANGELOG.md
var Changelog string

// Version 返回当前版本号，例如 0.1.2，取自更新日志最上面的版本。
func Version() string {
	_, latest, _ := strings.Cut(Changelog, "\n## ")
	version, _, _ := strings.Cut(latest, "（")
	return strings.TrimSpace(version)
}

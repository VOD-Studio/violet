// Package mofubot 内嵌随程序发布的更新日志。
package mofubot

import _ "embed"

// Changelog 是 CHANGELOG.md 的全文。
//
//go:embed CHANGELOG.md
var Changelog string

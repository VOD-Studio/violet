// Package version 提供构建期注入的版本号。
//
// 本地开发与 CI 镜像验证构建不注入，保持默认值 dev；生产镜像构建时经
// ldflags 注入发版 tag（去掉前导 v，如 2.8.9）。openapi.Info.Version
// 等对外展示的版本一律取自本包，禁止在别处手写版本字符串。
package version

import (
	"os"
	"time"
)

// Version 由构建命令经 -X violet-api/internal/version.Version 注入。
var Version = "dev"

// DeploymentTime 只接受部署方注入的 API 镜像切换时刻；无记录不使用启动或构建时间代替。
func DeploymentTime() *time.Time {
	at, err := time.Parse(time.RFC3339, os.Getenv("API_DEPLOYED_AT"))
	if err != nil {
		return nil
	}
	return &at
}

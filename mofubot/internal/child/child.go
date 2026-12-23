// Package child 启动 MofuBot 之外的程序时，准备环境变量并负责彻底结束它们。
package child

import "os"

// passed 是可以交给其他程序的环境变量。其余变量可能含有 MofuBot 自己的密钥，不能继承。
var passed = []string{"PATH", "LANG", "LC_ALL", "TZ", "SSL_CERT_FILE", "SSL_CERT_DIR",
	"HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "SystemRoot"}

// Environ 返回可以交给其他程序的环境变量，home 是它的主目录。
func Environ(home string) []string {
	out := []string{"HOME=" + home, "TMPDIR=" + os.TempDir()}
	for _, name := range passed {
		if v, ok := os.LookupEnv(name); ok {
			out = append(out, name+"="+v)
		}
	}
	return out
}

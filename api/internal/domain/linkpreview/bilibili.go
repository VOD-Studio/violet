package linkpreview

import (
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

var (
	videoID   = regexp.MustCompile(`^(BV[0-9A-Za-z]{10}|av[1-9][0-9]{0,18})$`)
	shortCode = regexp.MustCompile(`^[0-9A-Za-z_-]{1,64}$`)
)

func ValidBilibiliID(id string) bool { return videoID.MatchString(id) }

// BilibiliShortCode 仅接受无参数的 b23.tv 单段短码，不能由调用者指定请求地址。
func BilibiliShortCode(ref string) string {
	code, ok := strings.CutPrefix(ref, "b23.tv/")
	if !ok || !shortCode.MatchString(code) {
		return ""
	}
	return code
}

// BilibiliTarget 只提取短链跳转指向的视频，不跟随跳转访问目标页面。
func BilibiliTarget(location string) (id string, page, start int) {
	u, err := url.Parse(location)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.User != nil {
		return "", 0, 0
	}
	switch strings.ToLower(u.Host) {
	case "www.bilibili.com", "m.bilibili.com", "bilibili.com":
	default:
		return "", 0, 0
	}
	id, ok := strings.CutPrefix(strings.TrimSuffix(u.EscapedPath(), "/"), "/video/")
	if !ok || !ValidBilibiliID(id) {
		return "", 0, 0
	}
	q := u.Query()
	return id, positiveInt(q.Get("p")), positiveInt(q.Get("t"))
}

func positiveInt(raw string) int {
	n, err := strconv.ParseUint(raw, 10, 31)
	if err != nil {
		return 0
	}
	return int(n)
}

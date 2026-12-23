package assistant

import "slices"

// 可以使用某项扩展能力的人。
const (
	AccessAll    = "all"
	AccessUsers  = "users"
	AccessAdmins = "admins"
)

// Audience 限定一项扩展能力给谁用、在哪些网站用。
type Audience struct {
	Access string `json:"access"`
	// Sites 是允许使用的网站，空表示全部。
	Sites []string `json:"sites"`
}

// Valid 检查取值是否正确。
func (a Audience) Valid() bool {
	return slices.Contains([]string{AccessAll, AccessUsers, AccessAdmins}, a.Access)
}

// Allows 判断当前对话能否使用。聊天室里没有确定的身份，只有对所有人开放的能力可用。
func (a Audience) Allows(s Scope) bool {
	if len(a.Sites) > 0 && !slices.Contains(a.Sites, s.SiteID) {
		return false
	}
	return a.Access == AccessAll || (s.Identity != nil && (a.Access == AccessUsers || (a.Access == AccessAdmins && s.Identity.Admin)))
}

package assistant

import (
	"slices"
	"strings"
)

// 可以使用某项扩展能力的人。
const (
	AccessAll    = "all"
	AccessUsers  = "users"
	AccessAdmins = "admins"
)

// AnyRoom 用在 Audience.Rooms 里，表示全部聊天室。
const AnyRoom = "*"

// Audience 限定一项扩展能力给谁用、在哪些网站和聊天室用。
type Audience struct {
	Access string `json:"access"`
	// Sites 是允许使用的网站，空表示全部。
	Sites []string `json:"sites"`
	// People 是 Access 之外另行允许的用户 ID，不同网站的同一个 ID 都算。
	People []string `json:"people"`
	// Rooms 是允许使用的聊天室，写作“网站 ID/聊天室 ID”，也可以是 AnyRoom。
	// nil 表示随 Access 决定：对所有人开放时聊天室里也能用。
	Rooms []string `json:"rooms"`
}

// Normalize 去掉名单里的空白与重复项。
func (a *Audience) Normalize() {
	clean := func(list []string) []string {
		out := []string{}
		for _, v := range list {
			if v = strings.TrimSpace(v); v != "" && !slices.Contains(out, v) {
				out = append(out, v)
			}
		}
		return out
	}
	a.Sites, a.People = clean(a.Sites), clean(a.People)
	// 后台别处显示的是 Owner 的写法，直接复制过来也能用。
	for i, v := range a.People {
		a.People[i] = strings.TrimPrefix(v, "user:")
	}
	if a.Rooms != nil {
		a.Rooms = clean(a.Rooms)
	}
}

// Valid 检查取值是否正确。
func (a Audience) Valid() bool {
	return slices.Contains([]string{AccessAll, AccessUsers, AccessAdmins}, a.Access)
}

// Allows 判断当前对话能否使用。聊天室里没有确定的身份，只看聊天室本身是否允许。
func (a Audience) Allows(s Scope) bool {
	if len(a.Sites) > 0 && !slices.Contains(a.Sites, s.SiteID) {
		return false
	}
	if s.Room && a.Rooms != nil {
		return slices.Contains(a.Rooms, AnyRoom) || (s.RoomID != "" && slices.Contains(a.Rooms, s.SiteID+"/"+s.RoomID))
	}
	if a.Access == AccessAll {
		return true
	}
	if s.Room || s.Identity == nil {
		return false
	}
	return a.Access == AccessUsers || s.Identity.Admin || slices.Contains(a.People, s.Identity.Subject)
}

package assistant

import (
	"testing"

	"github.com/VOD-Studio/mofubot/protocol"
)

func TestAudience(t *testing.T) {
	guest := Scope{SiteID: "a"}
	user := Scope{SiteID: "a", Identity: &protocol.Identity{Subject: "u1"}}
	admin := Scope{SiteID: "a", Identity: &protocol.Identity{Subject: "u2", Admin: true}}
	room := Scope{SiteID: "a", Room: true, RoomID: "r1"}
	other := Scope{SiteID: "b", Room: true, RoomID: "r1"}
	for name, c := range map[string]struct {
		a     Audience
		allow []Scope
		deny  []Scope
	}{
		"所有人":      {Audience{Access: AccessAll}, []Scope{guest, user, admin, room}, nil},
		"所有人但不含群聊": {Audience{Access: AccessAll, Rooms: []string{}}, []Scope{guest, user}, []Scope{room}},
		"登录用户":     {Audience{Access: AccessUsers}, []Scope{user, admin}, []Scope{guest, room}},
		"管理员":      {Audience{Access: AccessAdmins}, []Scope{admin}, []Scope{guest, user, room}},
		"管理员和指定的人": {Audience{Access: AccessAdmins, People: []string{"u1"}}, []Scope{admin, user}, []Scope{guest, room}},
		"管理员和一个群":  {Audience{Access: AccessAdmins, Rooms: []string{"a/r1"}}, []Scope{admin, room}, []Scope{user, other}},
		"管理员和全部群":  {Audience{Access: AccessAdmins, Rooms: []string{AnyRoom}}, []Scope{room, other}, []Scope{user}},
		"只在另一个网站":  {Audience{Access: AccessAll, Sites: []string{"b"}}, []Scope{other}, []Scope{guest, room}},
	} {
		for _, s := range c.allow {
			if !c.a.Allows(s) {
				t.Errorf("%s：应允许 %+v", name, s)
			}
		}
		for _, s := range c.deny {
			if c.a.Allows(s) {
				t.Errorf("%s：不应允许 %+v", name, s)
			}
		}
	}
}

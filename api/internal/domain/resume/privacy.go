package resume

import (
	"strings"
	"unicode/utf8"
)

// PrivacyMask 服务端隐私脱敏策略值对象。
//
// 所有脱敏裁剪均在服务端完成，前端公开响应与 PDF 渲染入参均不携带被隐藏的原始值。
type PrivacyMask struct {
	// HidePhone 隐藏联系电话（公开主简历默认 true）。
	HidePhone bool `json:"hide_phone"`
	// HideWechat 隐藏微信号（公开主简历默认 true）。
	HideWechat bool `json:"hide_wechat"`
	// HideEmail 隐藏联系邮箱。
	HideEmail bool `json:"hide_email"`
	// HideLocation 隐藏所在城市。
	HideLocation bool `json:"hide_location"`
	// HideAvatar 隐藏头像。
	HideAvatar bool `json:"hide_avatar"`
	// HideSalary 隐藏求职意向中的期望薪资（公开主简历默认 true）。
	HideSalary bool `json:"hide_salary"`
	// ShowPersonalInfo 是否对外展示自定义个人信息键值（默认 false，即默认隐藏）。
	ShowPersonalInfo bool `json:"show_personal_info"`
	// AliasOrg 为 true 时将设置了对外代称的雇主/机构名替换为代称，并隐去机构说明。
	AliasOrg bool `json:"alias_org"`
	// HiddenSectionIDs 对外强制隐藏的区块 ID 列表。
	HiddenSectionIDs []string `json:"hidden_section_ids"`
	// HiddenBulletIDs 对外强制隐藏的要点 ID 列表（按私密链接挑选要点时使用）。
	HiddenBulletIDs []string `json:"hidden_bullet_ids,omitempty"`
	// Watermark 页脚水印文本（如「仅供某某查看」），空串表示不显示水印。
	Watermark string `json:"watermark,omitempty"`
}

// DefaultPublicPrivacyMask 返回公开主简历的默认脱敏策略：默认隐藏手机号、微信、期望薪资与个人信息。
func DefaultPublicPrivacyMask() PrivacyMask {
	return PrivacyMask{
		HidePhone:        true,
		HideWechat:       true,
		HideSalary:       true,
		ShowPersonalInfo: false,
		HiddenSectionIDs: []string{},
	}
}

// Normalize 去重并清理 ID 列表，规范化水印长度。
func (m PrivacyMask) Normalize() PrivacyMask {
	out := m
	out.HiddenSectionIDs = dedupeTrimmedIDs(m.HiddenSectionIDs)
	out.HiddenBulletIDs = dedupeTrimmedIDs(m.HiddenBulletIDs)
	out.Watermark = strings.TrimSpace(m.Watermark)
	if utf8.RuneCountInString(out.Watermark) > 60 {
		runes := []rune(out.Watermark)
		out.Watermark = string(runes[:60])
	}
	return out
}

func dedupeTrimmedIDs(raw []string) []string {
	if len(raw) == 0 {
		return []string{}
	}
	seen := make(map[string]bool, len(raw))
	cleaned := make([]string, 0, len(raw))
	for _, id := range raw {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		cleaned = append(cleaned, id)
	}
	return cleaned
}

// ApplyPrivacyMask 按脱敏策略与可见性标记裁剪文档，返回可直接对外暴露的副本。
func ApplyPrivacyMask(doc Document, mask PrivacyMask) Document {
	mask = mask.Normalize()
	hiddenSections := make(map[string]bool, len(mask.HiddenSectionIDs))
	for _, id := range mask.HiddenSectionIDs {
		hiddenSections[id] = true
	}
	hiddenBullets := make(map[string]bool, len(mask.HiddenBulletIDs))
	for _, id := range mask.HiddenBulletIDs {
		hiddenBullets[id] = true
	}

	out := Document{
		SchemaVersion: doc.SchemaVersion,
		Basics: Basics{
			Name:        doc.Basics.Name,
			EnglishName: doc.Basics.EnglishName,
			Headline:    doc.Basics.Headline,
			Website:     doc.Basics.Website,
			SummaryMD:   doc.Basics.SummaryMD,
			Links:       append([]Link(nil), doc.Basics.Links...),
		},
		Sections: make([]Section, 0, len(doc.Sections)),
	}
	if out.Basics.Links == nil {
		out.Basics.Links = []Link{}
	}
	if !mask.HideEmail {
		out.Basics.Email = doc.Basics.Email
	}
	if !mask.HidePhone {
		out.Basics.Phone = doc.Basics.Phone
	}
	if !mask.HideWechat {
		out.Basics.Wechat = doc.Basics.Wechat
	}
	if !mask.HideLocation {
		out.Basics.Location = doc.Basics.Location
	}
	if !mask.HideAvatar {
		out.Basics.AvatarMediaID = doc.Basics.AvatarMediaID
		out.Basics.AvatarURL = doc.Basics.AvatarURL
	}
	if mask.ShowPersonalInfo && len(doc.Basics.PersonalInfo) > 0 {
		out.Basics.PersonalInfo = append([]KeyValueItem(nil), doc.Basics.PersonalInfo...)
	}
	if doc.Basics.Intent != nil {
		intent := *doc.Basics.Intent
		if mask.HideSalary {
			intent.Salary = ""
		}
		if !intent.IsEmpty() {
			out.Basics.Intent = &intent
		}
	}

	for _, sec := range doc.Sections {
		if !sec.Visible || hiddenSections[sec.ID] {
			continue
		}
		visibleItems := make([]SectionItem, 0, len(sec.Items))
		for _, item := range sec.Items {
			if !item.Visible {
				continue
			}
			copied := maskSectionItem(item, mask.AliasOrg, hiddenBullets)
			visibleItems = append(visibleItems, copied)
		}
		if len(visibleItems) == 0 {
			continue
		}
		out.Sections = append(out.Sections, Section{
			ID:      sec.ID,
			Type:    sec.Type,
			Title:   sec.Title,
			Visible: true,
			Items:   visibleItems,
		})
	}
	return out
}

func maskSectionItem(item SectionItem, aliasOrg bool, hiddenBullets map[string]bool) SectionItem {
	copied := item
	if aliasOrg && strings.TrimSpace(copied.PublicAlias) != "" {
		copied.Title = copied.PublicAlias
		copied.OrgNote = ""
	}
	// 对外输出不携带内部代称配置字段，避免反向泄露真名/代称映射。
	copied.PublicAlias = ""

	if copied.Tags != nil {
		copied.Tags = append([]string(nil), item.Tags...)
	} else {
		copied.Tags = []string{}
	}
	if len(item.Bullets) > 0 {
		copied.Bullets = filterVisibleBullets(item.Bullets, hiddenBullets)
	}
	if len(item.SubProjects) > 0 {
		copied.SubProjects = filterVisibleSubProjects(item.SubProjects, hiddenBullets)
	}
	if len(item.Roles) > 0 {
		roles := make([]ExperienceRole, 0, len(item.Roles))
		for _, role := range item.Roles {
			if role.Hidden {
				continue
			}
			rc := role
			if len(role.Tags) > 0 {
				rc.Tags = append([]string(nil), role.Tags...)
			}
			if len(role.Bullets) > 0 {
				rc.Bullets = filterVisibleBullets(role.Bullets, hiddenBullets)
			}
			if len(role.SubProjects) > 0 {
				rc.SubProjects = filterVisibleSubProjects(role.SubProjects, hiddenBullets)
			}
			roles = append(roles, rc)
		}
		copied.Roles = roles
	}
	if len(item.Links) > 0 {
		links := make([]TypedLink, 0, len(item.Links))
		for _, lk := range item.Links {
			lc := lk
			if lc.IsPrivate {
				lc.URL = ""
			}
			links = append(links, lc)
		}
		copied.Links = links
	}
	return copied
}

// filterVisibleBullets 过滤隐藏要点；若某条「难点(hard)」被隐藏，紧随其后的配对「方案(sol)」一并隐藏。
func filterVisibleBullets(raw []Bullet, hiddenBullets map[string]bool) []Bullet {
	out := make([]Bullet, 0, len(raw))
	skipPairedSol := false
	for _, b := range raw {
		if b.Kind == BulletSol && skipPairedSol {
			skipPairedSol = false
			continue
		}
		if b.Hidden || hiddenBullets[b.ID] {
			skipPairedSol = b.Kind == BulletHard
			continue
		}
		skipPairedSol = false
		out = append(out, b)
	}
	return out
}

func filterVisibleSubProjects(raw []SubProject, hiddenBullets map[string]bool) []SubProject {
	out := make([]SubProject, 0, len(raw))
	for _, sp := range raw {
		if sp.Hidden {
			continue
		}
		sc := sp
		if len(sp.Bullets) > 0 {
			sc.Bullets = filterVisibleBullets(sp.Bullets, hiddenBullets)
		}
		out = append(out, sc)
	}
	return out
}

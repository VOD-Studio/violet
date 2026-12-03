package resume

import "strings"

// PrivacyMask 服务端隐私脱敏策略值对象。
//
// 所有脱敏裁剪均在服务端完成，前端公开响应与 PDF 渲染入参均不携带被隐藏的原始值。
type PrivacyMask struct {
	// HidePhone 隐藏联系电话（公开主简历默认 true）。
	HidePhone bool `json:"hide_phone"`
	// HideEmail 隐藏联系邮箱。
	HideEmail bool `json:"hide_email"`
	// HideLocation 隐藏所在城市。
	HideLocation bool `json:"hide_location"`
	// HideAvatar 隐藏头像。
	HideAvatar bool `json:"hide_avatar"`
	// HiddenSectionIDs 对外强制隐藏的区块 ID 列表。
	HiddenSectionIDs []string `json:"hidden_section_ids"`
}

// DefaultPublicPrivacyMask 返回公开主简历的默认脱敏策略：默认隐藏手机号防爬虫。
func DefaultPublicPrivacyMask() PrivacyMask {
	return PrivacyMask{
		HidePhone:        true,
		HiddenSectionIDs: []string{},
	}
}

// Normalize 去重并清理 HiddenSectionIDs。
func (m PrivacyMask) Normalize() PrivacyMask {
	out := m
	seen := make(map[string]bool, len(m.HiddenSectionIDs))
	cleaned := make([]string, 0, len(m.HiddenSectionIDs))
	for _, id := range m.HiddenSectionIDs {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		cleaned = append(cleaned, id)
	}
	out.HiddenSectionIDs = cleaned
	return out
}

// ApplyPrivacyMask 按脱敏策略与可见性标记裁剪文档，返回可直接对外暴露的副本。
func ApplyPrivacyMask(doc Document, mask PrivacyMask) Document {
	mask = mask.Normalize()
	hiddenSections := make(map[string]bool, len(mask.HiddenSectionIDs))
	for _, id := range mask.HiddenSectionIDs {
		hiddenSections[id] = true
	}

	out := Document{
		SchemaVersion: doc.SchemaVersion,
		Basics: Basics{
			Name:      doc.Basics.Name,
			Headline:  doc.Basics.Headline,
			Website:   doc.Basics.Website,
			SummaryMD: doc.Basics.SummaryMD,
			Links:     append([]Link(nil), doc.Basics.Links...),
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
	if !mask.HideLocation {
		out.Basics.Location = doc.Basics.Location
	}
	if !mask.HideAvatar {
		out.Basics.AvatarMediaID = doc.Basics.AvatarMediaID
		out.Basics.AvatarURL = doc.Basics.AvatarURL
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
			copied := item
			if copied.Tags != nil {
				copied.Tags = append([]string(nil), item.Tags...)
			} else {
				copied.Tags = []string{}
			}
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

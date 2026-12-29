package gorm

import (
	"bytes"
	"encoding/json"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

var (
	// 与 application/chat/mention.go 的 mentionTokenPattern 用户名段保持一致。
	mentionUsernamePattern       = regexp.MustCompile(`^[a-zA-Z0-9_-]{3,32}$`)
	federationAngleMention       = regexp.MustCompile(`^<@([A-Za-z0-9._-]{1,64}@[a-z0-9][a-z0-9.-]{0,252})>`)
	federationBareAddressMention = regexp.MustCompile(`^@([A-Za-z0-9._-]{1,64}@[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?)`)
)

type federationMentionMember struct {
	ID           uuid.UUID
	Username     string
	DisplayName  string
	FederationID string
	Left         bool
}

type federationMentionCandidate struct {
	Name   string
	Member federationMentionMember
}

// addressMentions 给出站消息里提及的本站成员补上域名。触发器不知道本站域名，只写了用户 ID。
func (r *ChatFederationRepository) addressMentions(payload json.RawMessage) json.RawMessage {
	var message map[string]json.RawMessage
	if !bytes.Contains(payload, []byte(`"mentions"`)) || json.Unmarshal(payload, &message) != nil {
		return payload
	}
	if edited, ok := message["content"]; ok {
		message["content"] = r.addressMentions(edited)
	}
	var mentions v1.Mentions
	if json.Unmarshal(message["mentions"], &mentions) == nil {
		for i, user := range mentions.Users {
			if !strings.Contains(user, "@") {
				mentions.Users[i] = user + "@" + r.domain
			}
		}
		message["mentions"], _ = json.Marshal(mentions)
	}
	out, err := json.Marshal(message)
	if err != nil {
		return payload
	}
	return out
}

func (r *ChatFederationRepository) localizeFederationMentions(tx *gorm.DB, room uuid.UUID, body string) (string, []string, error) {
	if !strings.Contains(body, "@") {
		return body, nil, nil
	}
	var members []federationMentionMember
	err := tx.Table("chat_conversation_members member").
		Select("u.id, u.username, coalesce(u.display_name, '') AS display_name, coalesce(u.federation_id, '') AS federation_id, (member.left_at IS NOT NULL) AS left").
		Joins("JOIN users u ON u.id = member.user_id").
		Where("member.conversation_id = ? AND u.deleted_at IS NULL AND (u.federation_id IS NOT NULL OR u.is_active)", room).
		Order("(member.left_at IS NOT NULL) ASC").
		Scan(&members).Error
	if err != nil {
		return body, nil, err
	}
	if extraAddrs := missingFederationAddresses(body, members); len(extraAddrs) > 0 {
		var extra []federationMentionMember
		if extraErr := tx.Table("users u").
			Select("u.id, u.username, coalesce(u.display_name, '') AS display_name, coalesce(u.federation_id, '') AS federation_id, true AS left").
			Where("u.deleted_at IS NULL AND u.federation_id IS NOT NULL AND lower(u.federation_id) IN ?", extraAddrs).
			Scan(&extra).Error; extraErr != nil {
			return body, nil, extraErr
		}
		members = append(members, extra...)
	}
	if len(members) == 0 {
		return body, nil, nil
	}
	localized, mentioned := rewriteFederationMentions(body, r.domain, members)
	return localized, mentioned, nil
}

func missingFederationAddresses(body string, members []federationMentionMember) []string {
	known := make(map[string]struct{}, len(members))
	for _, m := range members {
		if m.FederationID != "" {
			known[lowerASCII(m.FederationID)] = struct{}{}
		}
	}
	seen := make(map[string]struct{})
	var missing []string
	collect := func(addr string) {
		key := lowerASCII(addr)
		if _, ok := known[key]; ok {
			return
		}
		if _, ok := seen[key]; ok {
			return
		}
		seen[key] = struct{}{}
		missing = append(missing, key)
	}
	for i := 0; i < len(body); {
		if strings.HasPrefix(body[i:], "<@") {
			if match := federationAngleMention.FindStringSubmatch(body[i:]); len(match) == 2 {
				collect(match[1])
				i += len(match[0])
				continue
			}
		}
		if body[i] == '@' && !precededByWord(body[:i]) {
			if match := federationBareAddressMention.FindStringSubmatch(body[i:]); len(match) == 2 {
				after := body[i+len(match[0]):]
				if !followedByDomainChar(after) {
					collect(match[1])
					i += len(match[0])
					continue
				}
			}
		}
		_, width := utf8.DecodeRuneInString(body[i:])
		i += width
	}
	return missing
}

// rewriteFederationMentions 把入站联邦正文里的 <@id@domain>、@id@domain 与 @昵称/@用户名
// 翻译为本站统一的 @(username:uuid) 占位符，并仅返回被提及的本站活跃用户 ID。
func rewriteFederationMentions(body, localDomain string, members []federationMentionMember) (string, []string) {
	byAddress := make(map[string]federationMentionMember, len(members))
	nameOwner := make(map[string]uuid.UUID, len(members)*2)
	nameMember := make(map[string]federationMentionCandidate, len(members)*2)
	ambiguous := make(map[string]bool)

	registerName := func(raw string, m federationMentionMember) {
		name := strings.TrimSpace(raw)
		if name == "" {
			return
		}
		key := lowerASCII(name)
		if prev, exists := nameOwner[key]; exists && prev != m.ID {
			ambiguous[key] = true
			return
		}
		nameOwner[key] = m.ID
		nameMember[key] = federationMentionCandidate{Name: name, Member: m}
	}

	for _, m := range members {
		if m.ID == uuid.Nil || !mentionUsernamePattern.MatchString(m.Username) {
			continue
		}
		addr := m.FederationID
		if addr == "" && localDomain != "" {
			addr = m.ID.String() + "@" + localDomain
		}
		if addr != "" {
			key := lowerASCII(addr)
			if existing, exists := byAddress[key]; !exists || (existing.Left && !m.Left) {
				byAddress[key] = m
			}
		}
		// 仅仍在会话中的成员参与纯文本 @昵称/@用户名 匹配，已移出成员仅做地址展示兜底。
		if m.Left {
			continue
		}
		registerName(m.DisplayName, m)
		// 影子用户的 username 是内部生成的 remote_*，不参与纯文本 @name 匹配。
		if m.FederationID == "" {
			registerName(m.Username, m)
		}
	}

	candidates := make([]federationMentionCandidate, 0, len(nameMember))
	for key, cand := range nameMember {
		if !ambiguous[key] {
			candidates = append(candidates, cand)
		}
	}
	// 最长名优先，避免短前缀抢先截断长昵称。
	sort.Slice(candidates, func(i, j int) bool {
		if len(candidates[i].Name) != len(candidates[j].Name) {
			return len(candidates[i].Name) > len(candidates[j].Name)
		}
		return candidates[i].Name < candidates[j].Name
	})

	var out strings.Builder
	out.Grow(len(body))
	mentionedSet := make(map[uuid.UUID]bool)
	var mentioned []string
	emit := func(m federationMentionMember) {
		out.WriteString("@(")
		out.WriteString(m.Username)
		out.WriteByte(':')
		out.WriteString(m.ID.String())
		out.WriteByte(')')
		if m.FederationID == "" && !m.Left && !mentionedSet[m.ID] {
			mentionedSet[m.ID] = true
			mentioned = append(mentioned, m.ID.String())
		}
	}

	for i := 0; i < len(body); {
		if strings.HasPrefix(body[i:], "<@") {
			if match := federationAngleMention.FindStringSubmatch(body[i:]); len(match) == 2 {
				if m, ok := byAddress[lowerASCII(match[1])]; ok {
					emit(m)
					i += len(match[0])
					continue
				}
			}
		}
		if body[i] == '@' && !precededByWord(body[:i]) {
			if match := federationBareAddressMention.FindStringSubmatch(body[i:]); len(match) == 2 {
				after := body[i+len(match[0]):]
				if !followedByDomainChar(after) {
					if m, ok := byAddress[lowerASCII(match[1])]; ok {
						emit(m)
						i += len(match[0])
						continue
					}
				}
			}
			rest := body[i+1:]
			matched := false
			for _, cand := range candidates {
				if hasPrefixFoldASCII(rest, cand.Name) && hasMentionBoundaryAfter(cand.Name, rest[len(cand.Name):]) {
					emit(cand.Member)
					i += 1 + len(cand.Name)
					matched = true
					break
				}
			}
			if matched {
				continue
			}
		}
		r, width := utf8.DecodeRuneInString(body[i:])
		out.WriteRune(r)
		i += width
	}
	return out.String(), mentioned
}

func lowerASCII(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 'A' && c <= 'Z' {
			c += 'a' - 'A'
		}
		b.WriteByte(c)
	}
	return b.String()
}

func hasPrefixFoldASCII(s, prefix string) bool {
	if len(s) < len(prefix) {
		return false
	}
	for i := 0; i < len(prefix); i++ {
		a, b := s[i], prefix[i]
		if a == b {
			continue
		}
		if a >= 'A' && a <= 'Z' {
			a += 'a' - 'A'
		}
		if b >= 'A' && b <= 'Z' {
			b += 'a' - 'A'
		}
		if a != b {
			return false
		}
	}
	return true
}

func isASCIIWord(c byte) bool {
	return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_'
}

func precededByWord(prefix string) bool {
	if len(prefix) == 0 {
		return false
	}
	last := prefix[len(prefix)-1]
	return isASCIIWord(last) || last == '.' || last == '-'
}

func followedByDomainChar(rest string) bool {
	if len(rest) == 0 {
		return false
	}
	first := rest[0]
	if isASCIIWord(first) {
		return true
	}
	// 句末标点（如 "@1@lxq.info." 或 "@1@lxq.info..."）不视为域名延续，仅当后接标签字符才阻止匹配。
	return (first == '.' || first == '-') && len(rest) > 1 && isASCIIWord(rest[1])
}

func hasMentionBoundaryAfter(name, rest string) bool {
	if len(rest) == 0 {
		return true
	}
	first := rest[0]
	if first == '@' {
		return false
	}
	last := name[len(name)-1]
	if isASCIIWord(last) && isASCIIWord(first) {
		return false
	}
	return true
}

package gorm

import (
	"regexp"
	"strings"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

var federationMention = regexp.MustCompile(`<@([0-9a-fA-F-]{36})@([a-z0-9][a-z0-9.-]{0,252})>`)

func (r *ChatFederationRepository) localizeFederationMentions(tx *gorm.DB, room uuid.UUID, body string) (string, []string, error) {
	matches := federationMention.FindAllStringSubmatch(body, -1)
	ids, seen := make([]uuid.UUID, 0, len(matches)), make(map[uuid.UUID]bool, len(matches))
	for _, match := range matches {
		id, err := federationID(match[1])
		if err == nil && match[2] == r.domain && !seen[id] {
			ids = append(ids, id)
			seen[id] = true
		}
	}
	if len(ids) == 0 {
		return body, nil, nil
	}
	var users []struct {
		ID       uuid.UUID
		Username string
	}
	err := tx.Table("chat_conversation_members member").Select("u.id, u.username").
		Joins("JOIN users u ON u.id = member.user_id").
		Where("member.conversation_id = ? AND member.left_at IS NULL AND u.id IN ? AND u.federation_id IS NULL AND u.is_active AND u.deleted_at IS NULL", room, ids).
		Scan(&users).Error
	if err != nil {
		return "", nil, err
	}
	names := make(map[uuid.UUID]string, len(users))
	mentioned := make([]string, 0, len(users))
	for _, user := range users {
		names[user.ID] = user.Username
		mentioned = append(mentioned, user.ID.String())
	}
	for _, match := range matches {
		id, _ := federationID(match[1])
		if name := names[id]; match[2] == r.domain && name != "" {
			body = strings.ReplaceAll(body, match[0], "@("+name+":"+id.String()+")")
		}
	}
	return body, mentioned, nil
}

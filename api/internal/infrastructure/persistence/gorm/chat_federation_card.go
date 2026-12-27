package gorm

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"gorm.io/gorm"

	appchat "violet-api/internal/application/chat"
)

// Card 返回消息里的机器人卡片，并附上卡片里提到的人；不是卡片时返回 nil。
func (r *ChatFederationRepository) Card(ctx context.Context, room, message uuid.UUID) (*appchat.FederationCard, error) {
	db := r.db.WithContext(ctx)
	card, err := findFederationCard(db, r.domain, room, message)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, err
	}
	var rows []struct{ Address, Name, Avatar string }
	if err := db.Table("users u").Select(`coalesce(u.federation_id, u.id::text || '@' || ?) AS address,
		coalesce(nullif(u.display_name, ''), u.username) AS name, u.avatar_url AS avatar`, r.domain).
		Where("coalesce(u.federation_id, u.id::text || '@' || ?) IN ?", r.domain, card.Addresses()).Find(&rows).Error; err != nil {
		return nil, err
	}
	card.People = make(map[string]appchat.FederationCardPerson, len(rows))
	for _, row := range rows {
		card.People[row.Address] = appchat.FederationCardPerson{Name: row.Name, Avatar: row.Avatar}
	}
	return card, nil
}

func findFederationCard(db *gorm.DB, domain string, room, message uuid.UUID) (*appchat.FederationCard, error) {
	var record v1.MessageRecord
	if err := federationMessages(db, room).Where("f.message_id = ? AND f.event_type = ? AND m.deleted_at IS NULL", message, v1.EventExtCardCreate).
		Take(&record).Error; err != nil {
		return nil, err
	}
	card := &appchat.FederationCard{ID: record.FederationID, Bot: record.SenderFederationID, Fallback: record.FallbackText}
	if card.Bot == "" {
		card.Bot = record.SenderLocalUserID + "@" + domain
	}
	return card, json.Unmarshal(record.Content, &card.Content)
}

func (r *ChatFederationRepository) submitFederationCardAnswer(tx *gorm.DB, room v1.Room, actor, eventID uuid.UUID, in appchat.FederationRichAction) error {
	target, err := federationID(in.TargetID)
	if err != nil || in.Answer == nil || in.Answer.Action != v1.CardApprove && in.Answer.Action != v1.CardReject {
		return invalidFederationInput
	}
	roomID, err := federationID(room.LocalRoomID)
	if err != nil {
		return err
	}
	card, err := findFederationCard(tx, r.domain, roomID, target)
	if err != nil {
		return federationError(err)
	}
	siteAdmin, err := r.isSiteAdmin(tx, actor)
	if err != nil {
		return err
	}
	if err := appchat.CheckFederationCardAnswer(card.Content, actor.String()+"@"+r.domain, r.domain, siteAdmin, time.Now()); err != nil {
		return err
	}
	answer := v1.CardAnswerContent{CardID: card.ID, Action: in.Answer.Action}
	if answer.Action == v1.CardApprove {
		answer.Values = in.Answer.Values
	}
	body, err := json.Marshal(answer)
	if err != nil {
		return err
	}
	return queueFederationAction(tx, room, actor, eventID, v1.EventExtCardAnswer, body, "[卡片] 答复了："+card.Content.Title)
}

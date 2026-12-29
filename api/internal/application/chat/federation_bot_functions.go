package chat

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"

	domainchat "violet-api/internal/domain/chat"
)

const federationRoomNotifications = "violet.room_notifications"

type roomNotificationCallStore interface {
	CheckRoomNotificationActor(ctx context.Context, room, actor uuid.UUID) error
	ApplyRoomNotification(ctx context.Context, callID, bot string, room, actor uuid.UUID, muted bool) ([]domainchat.Event, error)
}

// FederationBotFunctionList carries the site policy added after the pinned v1 package.
type FederationBotFunctionList struct {
	Builtins   []string                    `json:"builtins"`
	Approval   []string                    `json:"approval"`
	Delegation []string                    `json:"delegation"`
	Automation []string                    `json:"automation"`
	Items      []federationBotFunctionItem `json:"items"`
}

type federationBotFunctionItem struct {
	v1.BotFunction
	Category string `json:"category,omitempty"`
}

type FederationBotFunctions struct {
	catalog FederationBotFunctionList
	store   roomNotificationCallStore
}

func NewFederationBotFunctions(store roomNotificationCallStore, builtins, approval, delegation []string, roomNotifications bool) *FederationBotFunctions {
	list := FederationBotFunctionList{
		Builtins:   enabledBotFunctions(builtins, builtins),
		Approval:   enabledBotFunctions(approval, builtins),
		Delegation: enabledBotFunctions(delegation, builtins),
		Automation: []string{},
		Items:      []federationBotFunctionItem{},
	}
	if roomNotifications {
		list.Items = append(list.Items, federationBotFunctionItem{
			Category: "个人设置",
			BotFunction: v1.BotFunction{
				Name: federationRoomNotifications, Title: "本群通知",
				Description: "静音或恢复自己的本群通知，不影响其他成员或自己的发言。",
				Risk:        v1.FunctionRiskConfirm, Scope: v1.FunctionScopeRoom, Ask: v1.FunctionAskLocalUser,
				Parameters: &v1.ParameterSchema{
					Type: "object", Required: []string{"muted"},
					Properties: map[string]v1.ParameterSchema{
						"muted": {Type: "boolean", Title: "静音通知", Description: "false 表示恢复通知"},
					},
				},
			},
		})
	}
	return &FederationBotFunctions{catalog: list, store: store}
}

func (s *FederationBotFunctions) WithAutomation(automation []string) *FederationBotFunctions {
	s.catalog.Automation = enabledBotFunctions(automation, s.catalog.Builtins)
	return s
}

func (s *FederationBotFunctions) List() FederationBotFunctionList { return s.catalog }

func (s *FederationBotFunctions) Preview(ctx context.Context, name string, in v1.BotFunctionCall) (v1.BotFunctionPreview, error) {
	call, err := s.roomNotificationCall(name, in)
	if err != nil {
		return v1.BotFunctionPreview{}, err
	}
	if err := s.store.CheckRoomNotificationActor(ctx, call.room, call.actor); err != nil {
		return v1.BotFunctionPreview{}, err
	}
	action := "恢复本群通知"
	if call.muted {
		action = "静音本群通知"
	}
	return v1.BotFunctionPreview{
		Title:   action + "？",
		Approve: action,
		Fields:  []v1.CardField{{Label: "影响范围", Value: "仅确认者自己的通知"}},
	}, nil
}

func (s *FederationBotFunctions) Execute(ctx context.Context, name string, in v1.BotFunctionCall) (v1.BotFunctionResult, []domainchat.Event, error) {
	call, err := s.roomNotificationCall(name, in)
	if err != nil {
		return v1.BotFunctionResult{}, nil, err
	}
	events, err := s.store.ApplyRoomNotification(ctx, in.CallID, in.BotFederationID, call.room, call.actor, call.muted)
	if err != nil {
		return v1.BotFunctionResult{}, nil, err
	}
	return v1.BotFunctionResult{Status: v1.CardDone, Note: "已更新确认者的本群通知设置"}, events, nil
}

type roomNotificationCall struct {
	room, actor uuid.UUID
	muted       bool
}

func (s *FederationBotFunctions) roomNotificationCall(name string, in v1.BotFunctionCall) (roomNotificationCall, error) {
	if name != federationRoomNotifications || len(s.catalog.Items) == 0 {
		return roomNotificationCall{}, FederationError{Status: http.StatusNotFound, Code: v1.ErrorCodeNotFound}
	}
	r, roomErr := uuid.Parse(in.LocalRoomID)
	u, actorErr := uuid.Parse(in.ActorLocalUserID)
	var args map[string]*bool
	if roomErr != nil || actorErr != nil || r == uuid.Nil || u == uuid.Nil ||
		in.CallID == "" || len(in.CallID) > 280 || strings.ContainsRune(in.CallID, 0) ||
		in.BotFederationID == "" || strings.ContainsRune(in.BotFederationID, 0) ||
		json.Unmarshal(in.Arguments, &args) != nil || len(args) != 1 || args["muted"] == nil {
		return roomNotificationCall{}, FederationError{Status: http.StatusBadRequest, Code: v1.ErrorCodeInvalidRequest}
	}
	return roomNotificationCall{room: r, actor: u, muted: *args["muted"]}, nil
}

func enabledBotFunctions(requested, builtins []string) []string {
	enabled := make([]string, 0, len(requested))
	for _, name := range requested {
		if slices.Contains(builtins, name) && !slices.Contains(enabled, name) {
			enabled = append(enabled, name)
		}
	}
	return enabled
}

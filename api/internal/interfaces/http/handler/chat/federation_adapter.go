package chat

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/rs/zerolog/log"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

type botCommandList struct {
	Items []appchat.BotCommand `json:"items"`
}

// FederationAdapter is mounted on a dedicated listener shared only with the local sidecar.
// received 在新的外站消息写入后调用，不得阻塞；为 nil 时忽略。
// commands 查询本站机器人给普通成员用的命令；为 nil 时不声明这项能力。
// functions 给出本站开放给对端机器人的清单；非 nil 的空清单仍声明该扩展。
func FederationAdapter(repo appchat.FederationStore, secret, uploadDir string, publish func(context.Context, []domainchat.Event),
	publishEphemeral func(uuid.UUID, v1.EphemeralEventRequest, []appchat.FederationEphemeralRecipient), received func(v1.WriteMessageRequest),
	commands func(ctx context.Context, botID, conversationID shared.ID) ([]appchat.BotCommand, error), functions *appchat.FederationBotFunctions,
) http.Handler {
	r := chi.NewRouter()
	want := sha256.Sum256([]byte(secret))
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			value, ok := strings.CutPrefix(req.Header.Get("Authorization"), "Bearer ")
			got := sha256.Sum256([]byte(value))
			if !ok || subtle.ConstantTimeCompare(got[:], want[:]) != 1 {
				writeAdapter(w, v1.ErrorResponse{Error: v1.ErrorDetail{Code: v1.ErrorCodeUnauthorized, Message: "invalid adapter credentials"}}, http.StatusUnauthorized)
				return
			}
			next.ServeHTTP(w, req)
		})
	})
	r.Route("/adapter/v1", func(r chi.Router) {
		r.Get("/capabilities", func(w http.ResponseWriter, req *http.Request) {
			capabilities := []string{
				v1.CapabilityCoreText, v1.CapabilityCoreMedia, v1.CapabilityCoreMediaFile, v1.CapabilityCoreMediaVoice, v1.CapabilityCoreReply, v1.CapabilityCoreEdit, v1.CapabilityCoreRedact,
				v1.CapabilityExtReaction, v1.CapabilityExtSticker, v1.CapabilityExtPat, v1.CapabilityExtPoll, v1.CapabilityExtCard,
				v1.CapabilityCoreRead, v1.CapabilityCoreDM, v1.CapabilityCoreGovernance, v1.CapabilityCoreEphemeral, v1.CapabilityCoreDraft,
			}
			if commands != nil {
				capabilities = append(capabilities, v1.CapabilityExtBotCommands)
			}
			if functions != nil {
				capabilities = append(capabilities, v1.CapabilityExtBotFunctions)
			}
			writeAdapter(w, v1.CapabilitiesResponse{AdapterVersion: v1.AdapterVersion, Capabilities: capabilities}, http.StatusOK)
		})
		if functions != nil {
			r.Get("/bot-functions", adapterQuery(func(*http.Request) (appchat.FederationBotFunctionList, error) {
				return functions.List(), nil
			}))
			r.Post("/bot-functions/{name}/preview", adapterInput(func(req *http.Request, in v1.BotFunctionCall) (v1.BotFunctionPreview, error) {
				return functions.Preview(req.Context(), chi.URLParam(req, "name"), in)
			}))
			r.Post("/bot-functions/{name}/execute", adapterGlobalWrite(publish, func(req *http.Request, in v1.BotFunctionCall) (v1.BotFunctionResult, []domainchat.Event, error) {
				return functions.Execute(req.Context(), chi.URLParam(req, "name"), in)
			}))
		}
		r.Get("/outbox", adapterQuery(func(req *http.Request) (v1.OutboxResponse, error) {
			after, limit := adapterPage(req)
			wait, _ := strconv.Atoi(req.URL.Query().Get("wait"))
			return repo.Outbox(req.Context(), after, limit, time.Duration(max(0, min(wait, 30)))*time.Second)
		}))
		r.Get("/media/{mediaID}", adapterMedia(repo, uploadDir))
		r.Head("/media/{mediaID}", adapterMedia(repo, uploadDir))
		badgeStore, hasBadges := repo.(appchat.FederationBadgeStore)
		r.Put("/shadow-users", adapterGlobalWrite(publish, func(req *http.Request, in appchat.FederatedUpsertShadowRequest) (appchat.FederatedShadowUser, []domainchat.Event, error) {
			if hasBadges {
				return badgeStore.UpsertShadowWithBadges(req.Context(), in)
			}
			u, events, err := repo.UpsertShadow(req.Context(), in.UpsertShadowUserRequest)
			return appchat.FederatedShadowUser{ShadowUser: u}, events, err
		}))
		r.Get("/shadow-users", adapterQuery(func(req *http.Request) (appchat.FederatedShadowUserListResponse, error) {
			after, limit := adapterPage(req)
			if hasBadges {
				return badgeStore.ListShadowsWithBadges(req.Context(), after, limit)
			}
			page, err := repo.ListShadows(req.Context(), after, limit)
			out := appchat.FederatedShadowUserListResponse{Items: make([]appchat.FederatedShadowUser, 0, len(page.Items)), NextCursor: page.NextCursor, HasMore: page.HasMore}
			for _, item := range page.Items {
				out.Items = append(out.Items, appchat.FederatedShadowUser{ShadowUser: item})
			}
			return out, err
		}))
		r.Get("/shadow-users/{address}", adapterQuery(func(req *http.Request) (appchat.FederatedShadowUser, error) {
			if hasBadges {
				return badgeStore.ShadowWithBadges(req.Context(), chi.URLParam(req, "address"))
			}
			u, err := repo.Shadow(req.Context(), chi.URLParam(req, "address"))
			return appchat.FederatedShadowUser{ShadowUser: u}, err
		}))
		r.Post("/shadow-users/{address}/anonymize", adapterGlobalWrite(publish, func(req *http.Request, in v1.AnonymizeShadowUserRequest) (appchat.FederatedShadowUser, []domainchat.Event, error) {
			if hasBadges {
				return badgeStore.AnonymizeShadowWithBadges(req.Context(), chi.URLParam(req, "address"), in)
			}
			u, events, err := repo.AnonymizeShadow(req.Context(), chi.URLParam(req, "address"), in)
			return appchat.FederatedShadowUser{ShadowUser: u}, events, err
		}))
		r.Put("/mirror-rooms", adapterInput(func(req *http.Request, in v1.UpsertMirrorRoomRequest) (v1.MirrorRoom, error) {
			return repo.UpsertMirror(req.Context(), in)
		}))
		r.Get("/mirror-rooms", adapterQuery(func(req *http.Request) (v1.MirrorRoomListResponse, error) {
			after, limit := adapterPage(req)
			return repo.Mirrors(req.Context(), after, limit)
		}))
		r.Get("/mirror-rooms/{address}", adapterQuery(func(req *http.Request) (v1.MirrorRoom, error) {
			return repo.Mirror(req.Context(), chi.URLParam(req, "address"))
		}))
		r.Get("/users/{user}", adapterByID("user", func(req *http.Request, id uuid.UUID) (appchat.FederatedLocalUser, error) {
			if hasBadges {
				return badgeStore.LocalUserWithBadges(req.Context(), id)
			}
			u, err := repo.LocalUser(req.Context(), id)
			return appchat.FederatedLocalUser{LocalUser: u}, err
		}))
		if commands != nil {
			r.Get("/users/{user}/commands", adapterByID("user", func(req *http.Request, id uuid.UUID) (botCommandList, error) {
				room, err := uuid.Parse(req.URL.Query().Get("local_room_id"))
				if err != nil {
					return botCommandList{}, appchat.FederationError{Status: http.StatusBadRequest, Code: v1.ErrorCodeInvalidRequest}
				}
				list, err := commands(req.Context(), shared.IDFromUUID(id), shared.IDFromUUID(room))
				if shared.IsDomainError(err, shared.CodeNotFound) {
					err = appchat.FederationError{Status: http.StatusNotFound, Code: v1.ErrorCodeNotFound}
				}
				return botCommandList{Items: list}, err
			}))
		}
		r.Get("/rooms", adapterQuery(func(req *http.Request) (v1.RoomListResponse, error) {
			after, limit := adapterPage(req)
			return repo.Rooms(req.Context(), req.URL.Query().Get("role"), after, limit)
		}))
		r.Post("/direct-messages", adapterInput(func(req *http.Request, in v1.OpenDirectMessageRequest) (v1.Room, error) {
			return repo.OpenDM(req.Context(), in)
		}))
		r.Route("/rooms/{room}", func(r chi.Router) {
			r.Get("/", adapterByID("room", func(req *http.Request, id uuid.UUID) (v1.Room, error) {
				return repo.Room(req.Context(), id)
			}))
			r.Get("/members", adapterByID("room", func(req *http.Request, id uuid.UUID) (v1.RoomMemberListResponse, error) {
				return repo.Members(req.Context(), id)
			}))
			r.Put("/members/{address}", adapterWrite(publish, func(req *http.Request, room uuid.UUID, in v1.MemberChangeRequest) (v1.RoomMember, []domainchat.Event, error) {
				return repo.ChangeMember(req.Context(), room, chi.URLParam(req, "address"), in)
			}))
			r.Put("/federation", adapterRoomInput(func(req *http.Request, room uuid.UUID, in v1.EnableFederationRequest) (v1.Room, error) {
				return repo.Enable(req.Context(), room, in)
			}))
			r.Delete("/federation", adapterRoomInput(func(req *http.Request, room uuid.UUID, in struct {
				Actor string `json:"actor_local_user_id"`
			},
			) (v1.Room, error) {
				return repo.Disable(req.Context(), room, in.Actor)
			}))
			r.Post("/invitations", adapterRoomInput(func(req *http.Request, room uuid.UUID, in v1.InviteRemoteUserRequest) (v1.InvitationRecord, error) {
				return repo.Invite(req.Context(), room, in)
			}))
			r.Get("/messages", adapterByID("room", func(req *http.Request, id uuid.UUID) (v1.MessageListResponse, error) {
				after, limit := adapterPage(req)
				return repo.Messages(req.Context(), id, req.URL.Query().Get("federation_id"), after, limit)
			}))
			r.Post("/messages", adapterWrite(publish, func(req *http.Request, room uuid.UUID, in v1.WriteMessageRequest) (v1.MessageRecord, []domainchat.Event, error) {
				record, events, err := repo.WriteMessage(req.Context(), room, in)
				if err == nil && len(events) > 0 && received != nil {
					received(in)
				}
				return record, events, err
			}))
			r.Post("/messages/ack", adapterWrite(publish, func(req *http.Request, room uuid.UUID, in v1.AckMessageRequest) (v1.MessageRecord, []domainchat.Event, error) {
				return repo.Ack(req.Context(), room, in)
			}))
			r.Post("/messages/reject", adapterReject)
			r.Patch("/messages/{address}", adapterWrite(publish, func(req *http.Request, room uuid.UUID, in v1.EditMessageRequest) (v1.MessageRecord, []domainchat.Event, error) {
				return repo.Edit(req.Context(), room, chi.URLParam(req, "address"), in)
			}))
			r.Post("/messages/{address}/redact", adapterWrite(publish, func(req *http.Request, room uuid.UUID, in v1.RedactMessageRequest) (v1.MessageRecord, []domainchat.Event, error) {
				return repo.Redact(req.Context(), room, chi.URLParam(req, "address"), in)
			}))
			r.Put("/messages/{address}/reactions", adapterWrite(publish, func(req *http.Request, room uuid.UUID, in v1.SetReactionRequest) (v1.ReactionRecord, []domainchat.Event, error) {
				return repo.Reaction(req.Context(), room, chi.URLParam(req, "address"), in)
			}))
			r.Put("/read-receipts", adapterWrite(publish, func(req *http.Request, room uuid.UUID, in v1.UpdateReadReceiptRequest) (v1.ReadReceipt, []domainchat.Event, error) {
				return repo.ReadReceipt(req.Context(), room, in)
			}))
			r.Post("/ephemeral", adapterEphemeral(repo, publishEphemeral))
		})
	})
	return r
}

// adapterReject 接收持有方拒收本站事件的通知。消息已经在本站显示，这里只留下记录供排查。
func adapterReject(w http.ResponseWriter, req *http.Request) {
	room, err := adapterID(req, "room")
	var in v1.RejectMessageRequest
	if err == nil && (json.NewDecoder(http.MaxBytesReader(w, req.Body, 16<<10)).Decode(&in) != nil || in.TxnID == "" || in.Code == "") {
		err = appchat.FederationError{Status: http.StatusBadRequest, Code: v1.ErrorCodeInvalidRequest}
	}
	if err != nil {
		status, detail := appchat.FederationStatus(err)
		writeAdapter(w, v1.ErrorResponse{Error: detail}, status)
		return
	}
	log.Warn().Str("conversation_id", room.String()).Str("txn_id", in.TxnID).Str("code", in.Code).
		Str("reason", in.Message).Msg("房间所在的站点拒收了这条事件，其他站点看不到")
	w.WriteHeader(http.StatusNoContent)
}

func validEphemeral(in v1.EphemeralEventRequest) bool {
	switch in.Kind {
	case v1.EphemeralKindTyping, v1.EphemeralKindPresence:
		return true
	case v1.EphemeralKindDraft:
		return in.TxnID != "" && len(in.TxnID) <= 256 && (in.Cancelled || in.Rev >= 1)
	}
	return false
}

func adapterEphemeral(repo appchat.FederationStore, publish func(uuid.UUID, v1.EphemeralEventRequest, []appchat.FederationEphemeralRecipient)) http.HandlerFunc {
	return func(w http.ResponseWriter, req *http.Request) {
		room, err := adapterID(req, "room")
		var in v1.EphemeralEventRequest
		if err == nil {
			decoder := json.NewDecoder(http.MaxBytesReader(w, req.Body, 128<<10))
			if decoder.Decode(&in) != nil || decoder.Decode(new(any)) != io.EOF ||
				!validEphemeral(in) {
				err = appchat.FederationError{Status: http.StatusBadRequest, Code: v1.ErrorCodeInvalidRequest}
			}
		}
		if err == nil {
			var recipients []appchat.FederationEphemeralRecipient
			recipients, err = repo.EphemeralAudience(req.Context(), room, in.SenderFederationID, in.TxnID)
			if err == nil {
				if publish != nil {
					publish(room, in, recipients)
				}
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		status, detail := appchat.FederationStatus(err)
		writeAdapter(w, v1.ErrorResponse{Error: detail}, status)
	}
}

func adapterPage(r *http.Request) (string, int) {
	query := r.URL.Query()
	limit, _ := strconv.Atoi(query.Get("limit"))
	if limit <= 0 {
		limit = 50
	}
	return query.Get("after"), min(limit, 200)
}

func writeAdapter(w http.ResponseWriter, out any, status int) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(out)
}

func adapterQuery[Out any](fn func(*http.Request) (Out, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, req *http.Request) {
		out, err := fn(req)
		if err == nil {
			writeAdapter(w, out, http.StatusOK)
			return
		}
		status, detail := appchat.FederationStatus(err)
		if status >= 500 && req.Context().Err() == nil {
			log.Error().Err(err).Str("path", req.URL.Path).Msg("Kizuna adapter request failed")
		}
		writeAdapter(w, v1.ErrorResponse{Error: detail}, status)
	}
}

func adapterByID[Out any](key string, fn func(*http.Request, uuid.UUID) (Out, error)) http.HandlerFunc {
	return adapterQuery(func(req *http.Request) (Out, error) {
		id, err := adapterID(req, key)
		if err != nil {
			var out Out
			return out, err
		}
		return fn(req, id)
	})
}

func adapterID(r *http.Request, key string) (uuid.UUID, error) {
	id, err := uuid.Parse(chi.URLParam(r, key))
	if err != nil {
		return uuid.Nil, appchat.FederationError{Status: http.StatusNotFound, Code: v1.ErrorCodeNotFound}
	}
	return id, nil
}

func adapterInput[In, Out any](fn func(*http.Request, In) (Out, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, req *http.Request) {
		var in In
		reader := http.MaxBytesReader(w, req.Body, 128<<10)
		decoder := json.NewDecoder(reader)
		err := decoder.Decode(&in)
		emptyDelete := err == io.EOF && req.Method == http.MethodDelete
		if !emptyDelete && (err != nil || decoder.Decode(new(any)) != io.EOF) {
			writeAdapter(w, v1.ErrorResponse{Error: v1.ErrorDetail{Code: v1.ErrorCodeInvalidRequest, Message: "invalid JSON body"}}, http.StatusBadRequest)
			return
		}
		adapterQuery(func(req *http.Request) (Out, error) { return fn(req, in) })(w, req)
	}
}

func adapterRoomInput[In, Out any](fn func(*http.Request, uuid.UUID, In) (Out, error)) http.HandlerFunc {
	return adapterInput(func(req *http.Request, in In) (Out, error) {
		id, err := adapterID(req, "room")
		if err != nil {
			var out Out
			return out, err
		}
		return fn(req, id, in)
	})
}

func adapterGlobalWrite[In, Out any](publish func(context.Context, []domainchat.Event), fn func(*http.Request, In) (Out, []domainchat.Event, error)) http.HandlerFunc {
	return adapterInput(func(req *http.Request, in In) (Out, error) {
		out, events, err := fn(req, in)
		if err == nil && len(events) > 0 && publish != nil {
			publish(req.Context(), events)
		}
		return out, err
	})
}

func adapterWrite[In, Out any](publish func(context.Context, []domainchat.Event), fn func(*http.Request, uuid.UUID, In) (Out, []domainchat.Event, error)) http.HandlerFunc {
	return adapterRoomInput(func(req *http.Request, id uuid.UUID, in In) (Out, error) {
		out, events, err := fn(req, id, in)
		if err == nil && len(events) > 0 && publish != nil {
			publish(req.Context(), events)
		}
		return out, err
	})
}

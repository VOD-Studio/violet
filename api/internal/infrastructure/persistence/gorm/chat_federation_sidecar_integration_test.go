package gorm

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	chat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
	chathttp "violet-api/internal/interfaces/http/handler/chat"
)

const sidecarTestSecret = "adapter-secret-for-violet-integration"

func TestChatFederationSidecarInterop(t *testing.T) {
	binary := os.Getenv("KIZUNA_TEST_BIN")
	if binary == "" {
		t.Skip("set KIZUNA_TEST_BIN to the Kizuna 0.1.0 executable")
	}
	ctx := context.Background()
	a, b := setupIntegrationDB(t), setupIntegrationDB(t)
	owner, guest := preseedAuthor(t, a), preseedAuthor(t, b)
	room := uuid.New()
	require.NoError(t, a.Create(&model.ChatConversation{ID: room, Kind: "room", Title: "跨站群聊", OwnerID: owner.UUID()}).Error)
	require.NoError(t, a.Create(&model.ChatConversationMember{ConversationID: room, UserID: owner.UUID(), Role: "owner"}).Error)
	addrA, addrB := startFederationTestSidecar(t, binary, a, "site-a.example"), startFederationTestSidecar(t, binary, b, "site-b.example")
	sidecarTestRequest(t, addrA.local, "/local/v1/peers", map[string]any{
		"domain": "site-b.example", "endpoint": addrB.public, "allow_insecure_http": true,
	}, new(map[string]any))
	sidecarTestRequest(t, addrB.local, "/local/v1/peers", map[string]any{
		"domain": "site-a.example", "endpoint": addrA.public, "allow_insecure_http": true,
	}, new(map[string]any))

	var federated v1.Room
	sidecarTestRequest(t, addrA.local, "/local/v1/rooms/"+room.String()+"/federate",
		map[string]string{"actor_local_user_id": owner.String()}, &federated)
	repoA, repoB := NewChatFederationRepository(a, "site-a.example"), NewChatFederationRepository(b, "site-b.example")
	_, err := repoA.Invite(ctx, room, v1.InviteRemoteUserRequest{ActorLocalUserID: owner.String(),
		TargetFederationID: guest.String() + "@site-b.example", TxnID: "invite-guest"})
	require.NoError(t, err)

	var mirrorID shared.ID
	require.Eventually(t, func() bool {
		mirror, err := repoB.Mirror(ctx, federated.FederationRoomID)
		if err != nil {
			return false
		}
		mirrorID, _ = shared.ParseID(mirror.LocalRoomID)
		_, err = NewChatRepository(b).FindByIDForMember(ctx, mirrorID, guest)
		return err == nil
	}, 12*time.Second, 100*time.Millisecond, "remote room and local membership")

	hostRepo := NewChatRepository(a)
	message, err := chat.NewTextMessage(shared.IDFromUUID(room), owner, "你好，远端用户", "host-message", time.Now(), nil)
	require.NoError(t, err)
	_, err = hostRepo.SaveMessage(ctx, message, []shared.ID{owner}, nil)
	require.NoError(t, err)
	var remote v1.MessageRecord
	require.Eventually(t, func() bool {
		page, err := repoB.Messages(ctx, mirrorID.UUID(), "", "", 20)
		if err != nil || len(page.Items) != 1 {
			return false
		}
		remote = page.Items[0]
		return remote.FallbackText == "你好，远端用户" && remote.FederationID != ""
	}, 12*time.Second, 100*time.Millisecond, "federated text delivery")
	require.NoError(t, message.Delete(owner, time.Now()))
	require.NoError(t, hostRepo.DeleteMessage(ctx, message))
	require.Eventually(t, func() bool {
		page, err := repoB.Messages(ctx, mirrorID.UUID(), remote.FederationID, "", 20)
		return err == nil && len(page.Items) == 1 && page.Items[0].Redacted && string(page.Items[0].Content) == "{}"
	}, 12*time.Second, 100*time.Millisecond, "federated redaction")

	var dm v1.Room
	sidecarTestRequest(t, addrA.local, "/local/v1/direct-messages", map[string]string{
		"initiator_local_user_id": owner.String(), "target_federation_id": guest.String() + "@site-b.example", "txn_id": "direct-message",
	}, &dm)
	require.Equal(t, v1.RoomKindDirect, dm.Kind)
	require.Eventually(t, func() bool {
		mirror, err := repoB.Mirror(ctx, dm.FederationRoomID)
		if err != nil {
			return false
		}
		id, err := shared.ParseID(mirror.LocalRoomID)
		if err != nil {
			return false
		}
		_, err = NewChatRepository(b).FindByIDForMember(ctx, id, guest)
		return err == nil
	}, 12*time.Second, 100*time.Millisecond, "private room reaches the accepting user")

	privateRoom, err := repoB.Mirror(ctx, dm.FederationRoomID)
	require.NoError(t, err)
	privateMessage, err := chat.NewTextMessage(shared.MustParseID(privateRoom.LocalRoomID), guest, "私聊回复", "guest-dm", time.Now(), nil)
	require.NoError(t, err)
	_, err = NewChatRepository(b).SaveMessage(ctx, privateMessage, []shared.ID{guest}, nil)
	require.NoError(t, err)
	require.Eventually(t, func() bool {
		page, err := repoA.Messages(ctx, uuid.MustParse(dm.LocalRoomID), "", "", 20)
		return err == nil && len(page.Items) == 1 && page.Items[0].FallbackText == "私聊回复"
	}, 12*time.Second, 100*time.Millisecond, "private text returns from the mirror to its owner")

	require.NoError(t, a.Exec("UPDATE users SET display_name = ? WHERE id = ?", "联邦新昵称", owner.UUID()).Error)
	require.Eventually(t, func() bool {
		profile, err := repoB.Shadow(ctx, owner.String()+"@site-a.example")
		return err == nil && profile.DisplayName == "联邦新昵称"
	}, 12*time.Second, 100*time.Millisecond, "profile changes propagate after commit")

	guestRepo := NewChatRepository(b)
	guestCtx := chat.WithFederationActor(ctx, guest)
	require.NoError(t, guestRepo.LeaveMember(guestCtx, shared.MustParseID(privateRoom.LocalRoomID), guest, time.Now()))
	require.NoError(t, guestRepo.LeaveMember(guestCtx, mirrorID, guest, time.Now()))
	guestAddress := guest.String() + "@site-b.example"
	for _, localRoom := range []uuid.UUID{room, uuid.MustParse(dm.LocalRoomID)} {
		require.Eventually(t, func() bool {
			members, err := repoA.Members(ctx, localRoom)
			if err != nil {
				return false
			}
			for _, member := range members.Items {
				if member.FederationID == guestAddress {
					return !member.Active
				}
			}
			return false
		}, 12*time.Second, 100*time.Millisecond, "leaving reaches the room owner")
	}
	guestUsers := NewUserRepository(b)
	guestAccount, err := guestUsers.FindByID(ctx, guest)
	require.NoError(t, err)
	guestAccount.Delete(time.Now())
	require.NoError(t, guestUsers.Save(ctx, guestAccount))
	require.Eventually(t, func() bool {
		profile, err := repoA.Shadow(ctx, guestAddress)
		return err == nil && profile.Anonymized && profile.DisplayName == "已注销用户"
	}, 12*time.Second, 100*time.Millisecond, "former federated members are anonymized on the peer")
}

type federationSidecarAddresses struct{ public, local string }

func startFederationTestSidecar(t *testing.T, binary string, db *gorm.DB, domain string) federationSidecarAddresses {
	t.Helper()
	adapter := httptest.NewServer(chathttp.FederationAdapter(NewChatFederationRepository(db, domain), sidecarTestSecret, t.TempDir(), nil, nil))
	t.Cleanup(adapter.Close)
	address := func() string {
		listener, err := net.Listen("tcp", "127.0.0.1:0")
		require.NoError(t, err)
		defer listener.Close()
		return listener.Addr().String()
	}
	public := address()
	local := address()
	folder := t.TempDir()
	cfg := filepath.Join(folder, "config.json")
	keys := filepath.Join(folder, "keys.json")
	data, err := json.Marshal(map[string]any{
		"server":  map[string]string{"domain": domain, "public_url": "http://" + public, "listen": public, "local_listen": local},
		"site":    map[string]string{"adapter_url": adapter.URL + "/adapter/v1"},
		"storage": map[string]string{"path": filepath.Join(folder, "db.sqlite")},
		"keys":    map[string]string{"file": keys},
	})
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(cfg, data, 0600))
	output, err := exec.Command(binary, "keys", "init", "--file", keys).CombinedOutput()
	require.NoError(t, err, "%s", output)
	child := exec.Command(binary, "serve", "--config", cfg)
	child.Env = append(os.Environ(), "KIZUNA_ADAPTER_SECRET="+sidecarTestSecret)
	log, err := os.Create(filepath.Join(folder, "sidecar.log"))
	require.NoError(t, err)
	child.Stdout, child.Stderr = log, log
	require.NoError(t, child.Start())
	t.Cleanup(func() {
		_ = child.Process.Kill()
		_ = child.Wait()
		_ = log.Close()
		if t.Failed() {
			data, _ := os.ReadFile(log.Name())
			t.Logf("%s sidecar:\n%s", domain, data)
		}
	})
	localURL := "http://" + local
	httpClient := http.Client{Timeout: time.Second}
	require.Eventually(t, func() bool {
		response, err := httpClient.Get(localURL + "/readyz")
		if err != nil {
			return false
		}
		defer response.Body.Close()
		return response.StatusCode == http.StatusOK
	}, 5*time.Second, 100*time.Millisecond)
	return federationSidecarAddresses{public: "http://" + public, local: localURL}
}

func sidecarTestRequest(t *testing.T, origin, path string, in, out any) {
	t.Helper()
	data, err := json.Marshal(in)
	require.NoError(t, err)
	req, err := http.NewRequest(http.MethodPost, origin+path, bytes.NewReader(data))
	require.NoError(t, err)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+sidecarTestSecret)
	client := http.Client{Timeout: 5 * time.Second}
	response, err := client.Do(req)
	require.NoError(t, err)
	defer response.Body.Close()
	result, err := io.ReadAll(response.Body)
	require.NoError(t, err)
	require.True(t, response.StatusCode >= 200 && response.StatusCode < 300, "%s: %s", path, result)
	require.NoError(t, json.Unmarshal(result, out))
}

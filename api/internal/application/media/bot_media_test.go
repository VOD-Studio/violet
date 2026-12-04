package media

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	"violet-api/internal/infrastructure/storage"
)

type botMediaRepo struct {
	fakeFileRepo
	saved *domainupload.File
}

func (r *botMediaRepo) Save(_ context.Context, file *domainupload.File) error {
	r.saved = file
	return nil
}

func TestSaveBotMedia(t *testing.T) {
	tmp := t.TempDir()
	repo := &botMediaRepo{}
	svc := NewUploadService(repo, nil, storage.NewLocalStorage(tmp, "/uploads/"), nil, filepath.Join(tmp, "chunks"), tmp, "/uploads/")
	ownerID := domainshared.NewID()
	data := validPNG(t)

	got, err := svc.SaveBotMedia(context.Background(), SaveBotMediaInput{
		OwnerID: ownerID, OriginalName: "../../avatar.png", MIMEType: "image/png", Data: data,
	})
	if err != nil {
		t.Fatalf("SaveBotMedia() error = %v", err)
	}
	if repo.saved == nil || repo.saved.Purpose() != domainupload.PurposeChat || !repo.saved.OwnerID().Equal(ownerID) {
		t.Fatalf("saved file = %#v", repo.saved)
	}
	if got.ID != repo.saved.ID().String() || got.MIMEType != "image/png" || got.Size != int64(len(data)) {
		t.Fatalf("result = %#v", got)
	}
	if !strings.HasPrefix(got.URL, "/uploads/chat/") || strings.Contains(got.URL, "avatar") {
		t.Fatalf("url = %q", got.URL)
	}
	rel := strings.TrimPrefix(got.URL, "/uploads/")
	if _, err := os.Stat(filepath.Join(tmp, filepath.FromSlash(rel))); err != nil {
		t.Fatalf("stat saved image: %v", err)
	}
}

func TestSaveBotMediaRejectsMIMEOrContentMismatch(t *testing.T) {
	tmp := t.TempDir()
	repo := &botMediaRepo{}
	svc := NewUploadService(repo, nil, storage.NewLocalStorage(tmp, "/uploads/"), nil, filepath.Join(tmp, "chunks"), tmp, "/uploads/")

	for _, tc := range []struct {
		name     string
		mimeType string
		data     []byte
	}{
		{name: "unsupported", mimeType: "text/plain", data: []byte("hello")},
		{name: "mismatch", mimeType: "image/jpeg", data: validPNG(t)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := svc.SaveBotMedia(context.Background(), SaveBotMediaInput{
				OwnerID: domainshared.NewID(), MIMEType: tc.mimeType, Data: tc.data,
			})
			if err == nil {
				t.Fatal("expected error")
			}
		})
	}
	if repo.saved != nil {
		t.Fatal("rejected media must not be saved")
	}
}

func TestSaveBotTweetImage(t *testing.T) {
	tmp := t.TempDir()
	repo := &botMediaRepo{}
	svc := NewUploadService(repo, nil, storage.NewLocalStorage(tmp, "/uploads/"), nil, filepath.Join(tmp, "chunks"), tmp, "/uploads/")
	ownerID := domainshared.NewID()

	got, err := svc.SaveBotTweetImage(context.Background(), SaveBotMediaInput{
		OwnerID: ownerID, OriginalName: "pic.png", MIMEType: "image/png", Data: validPNG(t),
	})
	if err != nil {
		t.Fatalf("SaveBotTweetImage() error = %v", err)
	}
	if repo.saved == nil || repo.saved.Purpose() != domainupload.PurposeTweet || !repo.saved.OwnerID().Equal(ownerID) {
		t.Fatalf("saved file = %#v", repo.saved)
	}
	if !strings.HasPrefix(got.URL, "/uploads/tweet/") {
		t.Fatalf("url = %q, want tweet purpose prefix", got.URL)
	}
}

func TestSaveBotTweetImageRejectsMismatch(t *testing.T) {
	tmp := t.TempDir()
	repo := &botMediaRepo{}
	svc := NewUploadService(repo, nil, storage.NewLocalStorage(tmp, "/uploads/"), nil, filepath.Join(tmp, "chunks"), tmp, "/uploads/")

	_, err := svc.SaveBotTweetImage(context.Background(), SaveBotMediaInput{
		OwnerID: domainshared.NewID(), MIMEType: "image/jpeg", Data: validPNG(t),
	})
	if err == nil {
		t.Fatal("expected MIME mismatch error")
	}
	if repo.saved != nil {
		t.Fatal("rejected media must not be saved")
	}
}

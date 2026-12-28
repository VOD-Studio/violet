package media

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	"violet-api/internal/infrastructure/storage"
)

type chatFileSessions struct {
	ownerMismatchSessionRepo
	file *domainupload.File
}

func (r *chatFileSessions) UpdateStatus(context.Context, domainshared.ID, string, string) (bool, error) {
	return true, nil
}

func (r *chatFileSessions) AppendChunk(_ context.Context, _ domainshared.ID, index int) error {
	s := r.session
	r.session = domainupload.ReconstructUploadSession(s.ID(), s.UserID(), s.FileName(), s.FileSize(), s.MimeType(), s.FileHash(), s.Purpose(),
		s.ChunkSize(), s.TotalChunks(), []int{index}, s.Status(), s.TmpPath(), time.Now().Add(time.Hour), time.Time{}, time.Time{}, nil)
	return nil
}

func (r *chatFileSessions) Complete(_ context.Context, _ domainshared.ID, file *domainupload.File) error {
	r.file = file
	return nil
}

func TestUploadChatFile(t *testing.T) {
	dir, owner := t.TempDir(), domainshared.NewID().String()
	upload := func(name, content string) (*chatFileSessions, error) {
		sessions := &chatFileSessions{}
		svc := NewUploadService(&fakeFileRepo{}, sessions, storage.NewLocalStorage(dir, "/uploads/"), nil, filepath.Join(dir, ".chunks"), dir, "/uploads/")
		init, err := svc.InitSession(t.Context(), InitSessionInput{
			UserID: owner, FileName: name, FileSize: 100, FileHash: "hash", MimeType: "text/html", Purpose: domainupload.PurposeChatFile,
		})
		if err != nil {
			return sessions, err
		}
		require.False(t, init.Instant)
		require.NoError(t, svc.SaveChunk(t.Context(), init.UploadID, 0, []byte(content), owner))
		_, err = svc.CompleteUpload(t.Context(), init.UploadID, owner)
		return sessions, err
	}

	const png = "\x89PNG\r\n\x1a\n不是完整图片也照原样保存"
	sessions, err := upload("../原图.PNG", png)
	require.NoError(t, err)
	require.Equal(t, "原图.PNG", sessions.file.OriginalName())
	require.Equal(t, "image/png", sessions.file.MimeType(), "不采用浏览器声明的类型")
	require.Empty(t, sessions.file.Thumbnail())
	stored, err := os.ReadFile(sessions.file.Path())
	require.NoError(t, err)
	require.Equal(t, png, string(stored))

	htmlSession, err := upload("demo.html", "<!DOCTYPE html><h1>Hi</h1>")
	require.NoError(t, err)
	require.Equal(t, "text/html", htmlSession.file.MimeType())

	for name, content := range map[string]string{"a.svg": "<svg>", "a.exe": "MZ", "a.pdf": "<html>", "a.txt": ""} {
		sessions, err := upload(name, content)
		require.Error(t, err, name)
		require.Nil(t, sessions.file, name)
	}

	svc := NewUploadService(nil, nil, nil, nil, dir, dir, "/uploads/")
	_, err = svc.InitSession(t.Context(), InitSessionInput{
		UserID: owner, FileName: "a.zip", FileSize: domainupload.MaxChatFileSize + 1, Purpose: domainupload.PurposeChatFile,
	})
	require.ErrorContains(t, err, "50MB")
}

// 声明的大小不可信，以合并后的实际大小为准。
func TestCheckChatFileActualSize(t *testing.T) {
	path := filepath.Join(t.TempDir(), "merged")
	require.NoError(t, os.WriteFile(path, []byte("PK\x03\x04"), 0o600))
	_, err := checkChatFile(path, "a.zip")
	require.NoError(t, err)
	require.NoError(t, os.Truncate(path, domainupload.MaxChatFileSize+1))
	_, err = checkChatFile(path, "a.zip")
	require.Error(t, err)
}

package mofubot

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"image"
	"image/color/palette"
	"image/gif"
	"image/png"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	_ "golang.org/x/image/webp"

	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	imageproc "violet-api/internal/infrastructure/image"
)

func TestPicturesCompress(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("没有安装 ffmpeg")
	}
	noise := func(w int) *image.Paletted {
		img := image.NewPaletted(image.Rect(0, 0, w, w), palette.Plan9)
		for i := range img.Pix {
			img.Pix[i] = uint8(rand.IntN(256))
		}
		return img
	}
	var animation, still bytes.Buffer
	require.NoError(t, gif.EncodeAll(&animation, &gif.GIF{Image: []*image.Paletted{noise(400), noise(400)}, Delay: []int{10, 10}}))
	require.NoError(t, png.Encode(&still, noise(1200)))
	for mime, data := range map[string][]byte{"image/gif": animation.Bytes(), "image/png": still.Bytes()} {
		got, out, err := Pictures{}.Compress(t.Context(), mime, data)
		require.NoError(t, err)
		assert.Equal(t, "image/webp", got)
		assert.Less(t, len(out), len(data))
		require.Equal(t, len(out)-8, int(binary.LittleEndian.Uint32(out[4:])), "输出到管道时也要写对文件长度")
		_, format, err := image.DecodeConfig(bytes.NewReader(out))
		require.NoError(t, err)
		assert.Equal(t, "webp", format)
		dir := t.TempDir()
		path := filepath.Join(dir, "p.webp")
		require.NoError(t, os.WriteFile(path, out, 0o600))
		_, err = imageproc.NewProcessor(dir, "/uploads", nil, imageproc.NewEncoder()).Validate(path)
		require.NoError(t, err, "%s：保存前的检查要能通过", mime)
	}

	got, out, err := Pictures{}.Compress(t.Context(), "image/gif", []byte("坏的"))
	require.Error(t, err)
	assert.Equal(t, "image/gif", got)
	assert.Equal(t, "坏的", string(out), "失败时仍返回原图")
	got, out, err = Pictures{}.Compress(t.Context(), "image/webp", []byte("原样"))
	require.NoError(t, err)
	assert.Equal(t, "image/webp原样", got+string(out))
}

func TestCompressVoice(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("没有安装 ffmpeg")
	}
	wav, err := exec.CommandContext(t.Context(), "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=duration=2:sample_rate=24000", "-f", "wav", "pipe:1").Output()
	require.NoError(t, err)
	mime, out, err := Pictures{}.CompressVoice(t.Context(), "audio/wav", wav)
	require.NoError(t, err)
	assert.Equal(t, "audio/mpeg", mime)
	assert.Less(t, len(out), len(wav)/3)

	song, err := exec.CommandContext(t.Context(), "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "anoisesrc=d=2:r=44100", "-f", "lavfi", "-i", "sine=d=2:r=44100",
		"-filter_complex", "join=inputs=2:channel_layout=stereo", "-f", "wav", "pipe:1").Output()
	require.NoError(t, err)
	_, out, err = Pictures{}.CompressVoice(t.Context(), "audio/wav", song)
	require.NoError(t, err)
	probe := exec.CommandContext(t.Context(), "ffprobe", "-v", "error", "-show_entries", "stream=sample_rate,channels", "-of", "csv=p=0", "-i", "pipe:0")
	probe.Stdin = bytes.NewReader(out)
	shape, err := probe.Output()
	require.NoError(t, err)
	assert.Equal(t, "44100,2", strings.TrimSpace(string(shape)), "歌曲保留立体声")
	assert.Greater(t, len(out), 2*96000/8, "码率不能降到说话的水平")

	mime, out, err = Pictures{}.CompressVoice(t.Context(), "audio/wav", []byte("坏的"))
	require.Error(t, err)
	assert.Equal(t, "audio/wav坏的", mime+string(out))
}

func TestImagesDataURL(t *testing.T) {
	picture := []byte("\x89PNG\r\n\x1a\n0000")
	sidecar := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/local/v1/media/pic@site-b.example" || r.Header.Get("Authorization") != "Bearer secret" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write(picture)
	}))
	defer sidecar.Close()
	dir := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(dir, "a.png"), picture, 0o600))
	images := NewImages(dir, "/uploads", sidecar.URL+"/", "secret")
	remote := "/api/v1/chat/conversations/1/messages/2/federated-media/"
	for address, want := range map[string]bool{
		"/uploads/a.png": true, remote + "pic@site-b.example": true, remote + "pic%40site-b.example": true,
		"/uploads/../a.png": false, remote + "other": false, "https://other.example/federated-media/pic@site-b.example": false,
	} {
		assert.Equal(t, want, strings.HasPrefix(images.DataURL(t.Context(), address), "data:image/png;base64,"), address)
	}
	assert.Empty(t, NewImages(dir, "/uploads", "", "").DataURL(t.Context(), remote+"pic@site-b.example"))
}

func TestVoiceUsesItsOwnSizeLimit(t *testing.T) {
	dir := t.TempDir()
	images := NewImages(dir, "/uploads", "", "")
	for size, readable := range map[int64]bool{maxImage + 1: true, maxVoice: true, maxVoice + 1: false} {
		require.NoError(t, os.WriteFile(filepath.Join(dir, "v.mp3"), make([]byte, size), 0o600))
		require.Equal(t, readable, images.VoiceURL(t.Context(), "/uploads/v.mp3", "audio/mpeg") != "", size)
	}
	require.NoError(t, os.WriteFile(filepath.Join(dir, "p.png"), append([]byte("\x89PNG\r\n\x1a\n"), make([]byte, maxImage)...), 0o600))
	require.Empty(t, images.DataURL(t.Context(), "/uploads/p.png"))
}

func TestImagesFileURL(t *testing.T) {
	pdf := []byte("%PDF-1.4\nhello")
	sidecar := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/local/v1/media/doc@site-b.example" || r.Header.Get("Authorization") != "Bearer secret" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write(pdf)
	}))
	defer sidecar.Close()

	dir := t.TempDir()
	chatFileDir := filepath.Join(dir, "chat-file")
	require.NoError(t, os.MkdirAll(chatFileDir, 0o700))
	localPath := filepath.Join(chatFileDir, "spec.md")
	require.NoError(t, os.WriteFile(localPath, []byte("# Spec\n"), 0o600))
	bigPath := filepath.Join(chatFileDir, "big.bin")
	require.NoError(t, os.WriteFile(bigPath, make([]byte, maxFile+1), 0o600))

	botID, roomID, msgID, fileID, bigID := domainshared.NewID(), domainshared.NewID(), domainshared.NewID(), domainshared.NewID(), domainshared.NewID()
	localFile, err := domainupload.NewFile(fileID, botID, domainupload.PurposeChatFile, "spec.md", localPath, "/uploads/chat-file/spec.md", 7, "text/markdown", strings.Repeat("a", 64))
	require.NoError(t, err)
	bigFile, err := domainupload.NewFile(bigID, botID, domainupload.PurposeChatFile, "big.bin", bigPath, "/uploads/chat-file/big.bin", maxFile+1, "application/octet-stream", strings.Repeat("b", 64))
	require.NoError(t, err)

	images := NewImages(dir, "/uploads", sidecar.URL, "secret").WithFiles(func(_ context.Context, viewer, room, message, media domainshared.ID) (*domainupload.File, error) {
		if !viewer.Equal(botID) || !room.Equal(roomID) || !message.Equal(msgID) {
			return nil, domainshared.NotFound("file")
		}
		if media.Equal(fileID) {
			return localFile, nil
		}
		if media.Equal(bigID) {
			return bigFile, nil
		}
		return nil, domainshared.NotFound("file")
	})

	// 本站隔离目录中的聊天文件通过 FileForViewer 校验后读取。
	gotLocal := images.FileURL(t.Context(), botID, roomID, msgID, fileID, "/api/v1/chat/conversations/"+roomID.String()+"/messages/"+msgID.String()+"/files/"+fileID.String(), "spec.md", "application/octet-stream")
	assert.Equal(t, "data:text/markdown;base64,"+base64.StdEncoding.EncodeToString([]byte("# Spec\n")), gotLocal)

	// 超过 10 MB 上限的文件返回空（降级为仅文件名）。
	assert.Empty(t, images.FileURL(t.Context(), botID, roomID, msgID, bigID, "/api/v1/chat/conversations/"+roomID.String()+"/messages/"+msgID.String()+"/files/"+bigID.String(), "big.bin", "application/octet-stream"))

	// 跨站联邦文件通过 Kizuna 边车读取，并依据文件名还原 MIME。
	remote := "/api/v1/chat/conversations/1/messages/2/federated-media/doc%40site-b.example"
	gotRemote := images.FileURL(t.Context(), botID, roomID, msgID, domainshared.ID{}, remote, "report.pdf", "application/octet-stream")
	assert.Equal(t, "data:application/pdf;base64,"+base64.StdEncoding.EncodeToString(pdf), gotRemote)
}

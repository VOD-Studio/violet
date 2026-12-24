package image

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
)

// TestValidate_DetectsRealMIME 校验真实图片应返回其 MIME
func TestValidate_DetectsRealMIME(t *testing.T) {
	p := NewProcessor("uploads", "/uploads/", nil, NewEncoder())
	mime, err := p.Validate(filepath.Join("testdata", "sample.jpg"))
	if err != nil {
		t.Fatalf("校验失败: %v", err)
	}
	if mime != "image/jpeg" {
		t.Fatalf("期望 image/jpeg,实际 %s", mime)
	}
}

// TestValidate_RejectsCorrupt 损坏/非图片文件应校验失败
func TestValidate_RejectsCorrupt(t *testing.T) {
	tmp := filepath.Join(t.TempDir(), "fake.jpg")
	if err := os.WriteFile(tmp, []byte("not an image"), 0o644); err != nil {
		t.Fatal(err)
	}
	p := NewProcessor("uploads", "/uploads/", nil, NewEncoder())
	if _, err := p.Validate(tmp); err == nil {
		t.Fatal("损坏文件应校验失败")
	}
}

// TestDimensions 读取测试图宽高
func TestDimensions(t *testing.T) {
	p := NewProcessor("uploads", "/uploads/", nil, NewEncoder())
	w, h := p.Dimensions(filepath.Join("testdata", "sample.png"), "image/png")
	if w != 200 || h != 150 {
		t.Fatalf("期望 200x150,实际 %dx%d", w, h)
	}
}

// TestTranscode_PNGToWebP PNG 转 WebP 应产出合法结果路径
func TestTranscode_PNGToWebP(t *testing.T) {
	p := NewProcessor("uploads", "/uploads/", nil, NewEncoder())
	res, err := p.Transcode(
		filepath.Join("testdata", "sample.png"),
		t.TempDir(), uuid.New().String(), "image/png",
	)
	if err != nil {
		t.Fatalf("转码失败: %v", err)
	}
	if res.Path == "" {
		t.Fatal("转码结果路径为空")
	}
	// 结果文件应存在
	if _, err := os.Stat(res.Path); err != nil {
		t.Fatalf("结果文件不存在: %v", err)
	}
}

// TestTranscode_GIFSkipped GIF 应原样保留(不转码)
func TestTranscode_GIFSkipped(t *testing.T) {
	p := NewProcessor("uploads", "/uploads/", nil, NewEncoder())
	res, err := p.Transcode(
		filepath.Join("testdata", "sample.gif"),
		t.TempDir(), uuid.New().String(), "image/gif",
	)
	if err != nil {
		t.Fatalf("转码失败: %v", err)
	}
	if res.MimeType != "image/gif" {
		t.Fatalf("GIF 应保留 image/gif,实际 %s", res.MimeType)
	}
	if res.Ext != ".gif" {
		t.Fatalf("GIF 扩展名应为 .gif,实际 %s", res.Ext)
	}
}

// TestVideoDimensionsAndThumbnail 竖拍的视频按转正后的宽高记录，不到 1 秒的视频也有封面
func TestVideoDimensionsAndThumbnail(t *testing.T) {
	for _, tool := range []string{"ffmpeg", "ffprobe"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skipf("%s 未安装", tool)
		}
	}
	dir := t.TempDir()
	flat, upright := filepath.Join(dir, "flat.mp4"), filepath.Join(dir, "upright.mp4")
	run := func(args ...string) {
		t.Helper()
		if out, err := exec.Command("ffmpeg", append([]string{"-v", "error", "-y"}, args...)...).CombinedOutput(); err != nil {
			t.Fatalf("生成视频失败: %v %s", err, out)
		}
	}
	run("-f", "lavfi", "-i", "testsrc=size=160x90:rate=10:duration=0.5", "-c:v", "mpeg4", flat)
	run("-display_rotation", "90", "-i", flat, "-c", "copy", upright)

	p := NewProcessor(dir, "/uploads/", nil, NewEncoder())
	if w, h := p.Dimensions(flat, "video/mp4"); w != 160 || h != 90 {
		t.Fatalf("期望 160x90,实际 %dx%d", w, h)
	}
	if w, h := p.Dimensions(upright, "video/mp4"); w != 90 || h != 160 {
		t.Fatalf("期望 90x160,实际 %dx%d", w, h)
	}
	if url := p.Thumbnail(flat, "short", "chat", "video/mp4"); url != "/uploads/chat/short_thumb.jpg" {
		t.Fatalf("短视频没有封面: %q", url)
	}
	if info, err := os.Stat(filepath.Join(dir, "chat", "short_thumb.jpg")); err != nil || info.Size() == 0 {
		t.Fatalf("封面为空: %v", err)
	}
}

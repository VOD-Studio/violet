// Package image 实现受策略约束的图片解码、编码与缓存。
package image

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/disintegration/imaging"
	"github.com/rs/zerolog/log"

	domainimage "violet-api/internal/domain/image"
	domainsettings "violet-api/internal/domain/settings"
	domainupload "violet-api/internal/domain/upload"
)

// Processor 上传图片处理器。
type Processor struct {
	uploadDir string
	urlPrefix string
	policies  domainimage.PolicyProvider
	encoder   *Encoder
	ctx       context.Context
	policy    *domainsettings.ImagePolicy
	last      *atomic.Pointer[decodedSource]
}

// decodedSource 是一次请求里最近解码的图片，校验、转码、取尺寸和缩略图共用；图片只读。
type decodedSource struct {
	data   []byte
	source sourceImage
}

// NewProcessor 创建图片处理器；encoder 必须与动态图片管线共用。
func NewProcessor(uploadDir, urlPrefix string, policies domainimage.PolicyProvider, encoder *Encoder) *Processor {
	return &Processor{uploadDir: uploadDir, urlPrefix: urlPrefix, policies: policies, encoder: encoder, ctx: context.Background()}
}

var _ domainupload.ImageProcessor = (*Processor)(nil)

// ForRequest 固定策略，后续校验、转码和缩略图使用同一份值，同一张图只解码一次。
func (p *Processor) ForRequest(ctx context.Context) domainupload.ImageProcessor {
	copy := *p
	policy := imagePolicy(p.policies)
	copy.ctx, copy.policy, copy.last = ctx, &policy, new(atomic.Pointer[decodedSource])
	return &copy
}

func (p *Processor) currentPolicy() domainsettings.ImagePolicy {
	if p.policy != nil {
		return *p.policy
	}
	return imagePolicy(p.policies)
}

func (p *Processor) source(path string, policy domainsettings.ImagePolicy) (sourceImage, []byte, error) {
	data, err := readSource(path, policy)
	if err != nil {
		return sourceImage{}, nil, err
	}
	if p.last != nil {
		if last := p.last.Load(); last != nil && bytes.Equal(data, last.data) {
			return last.source, data, nil
		}
	}
	source, err := decodeSource(data, policy)
	if err == nil && p.last != nil {
		p.last.Store(&decodedSource{data, source})
	}
	return source, data, err
}

func (p *Processor) begin(policy domainsettings.ImagePolicy) (context.Context, func(), error) {
	ctx, cancel := context.WithTimeout(p.ctx, time.Duration(policy.EncodeTimeoutSeconds)*time.Second)
	release, err := p.encoder.acquire(ctx, policy.MaxConcurrent)
	if err != nil {
		cancel()
		return nil, nil, err
	}
	return ctx, func() { release(); cancel() }, nil
}

// Validate 先检查字节、尺寸和累计动画像素，再完整验证压缩内容。
func (p *Processor) Validate(path string) (string, error) {
	policy := p.currentPolicy()
	ctx, done, err := p.begin(policy)
	if err != nil {
		return "", err
	}
	defer done()
	source, _, err := p.source(path, policy)
	if err != nil {
		return "", err
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	return source.mime, nil
}

// Dimensions 读取图片经过相同安全检查的尺寸，或视频按正常方向显示时的尺寸。
func (p *Processor) Dimensions(path, mime string) (int, int) {
	policy := p.currentPolicy()
	ctx, done, err := p.begin(policy)
	if err != nil {
		return 0, 0
	}
	defer done()
	if strings.HasPrefix(mime, "video/") {
		return videoDimensions(ctx, path)
	}
	source, _, err := p.source(path, policy)
	if err != nil {
		return 0, 0
	}
	return source.width, source.height
}

// videoDimensions 手机竖着拍的视频按横向存储并附带旋转角度，这里返回转正以后的宽高。
func videoDimensions(ctx context.Context, path string) (int, int) {
	output, err := exec.CommandContext(ctx, "ffprobe", "-v", "error", "-select_streams", "v:0",
		"-show_entries", "stream=width,height:stream_side_data=rotation", "-of", "json", path).Output()
	if err != nil {
		log.Warn().Err(err).Msg("读取视频尺寸失败")
		return 0, 0
	}
	var probe struct {
		Streams []struct {
			Width    int `json:"width"`
			Height   int `json:"height"`
			SideData []struct {
				Rotation int `json:"rotation"`
			} `json:"side_data_list"`
		} `json:"streams"`
	}
	if json.Unmarshal(output, &probe) != nil || len(probe.Streams) == 0 {
		return 0, 0
	}
	stream := probe.Streams[0]
	for _, side := range stream.SideData {
		if side.Rotation%180 != 0 {
			return stream.Height, stream.Width
		}
	}
	return stream.Width, stream.Height
}

// Transcode GIF/WebP 保留原文件；JPEG/PNG 使用真实质量和方法编码，只有体积更小时采用。
func (p *Processor) Transcode(srcPath, destDir, fileUUID, srcMime string) (domainupload.ProcessResult, error) {
	policy := p.currentPolicy()
	ctx, done, err := p.begin(policy)
	if err != nil {
		return domainupload.ProcessResult{}, err
	}
	defer done()
	source, original, err := p.source(srcPath, policy)
	if err != nil {
		return domainupload.ProcessResult{}, err
	}
	if source.mime != srcMime {
		return domainupload.ProcessResult{}, fmt.Errorf("图片 MIME 与文件内容不一致")
	}
	data, mime := original, source.mime
	if source.mime != "image/gif" && source.mime != "image/webp" {
		encoded, err := encodeWebP(ctx, source.image, policy)
		if err != nil {
			return domainupload.ProcessResult{}, err
		}
		if len(encoded) < len(original) {
			data, mime = encoded, "image/webp"
		}
	}
	if int64(len(data)) > policy.MaxOutputBytes {
		return domainupload.ProcessResult{}, fmt.Errorf("图片超过输出字节限制")
	}
	ext := extFromMime(mime)
	dst := filepath.Join(destDir, fileUUID+ext)
	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return domainupload.ProcessResult{}, err
	}
	if err := os.WriteFile(dst, data, 0o644); err != nil {
		return domainupload.ProcessResult{}, err
	}
	return domainupload.ProcessResult{Path: dst, MimeType: mime, Ext: ext}, nil
}

// Thumbnail 保留动画和透明度；不透明静态图使用可配置的 JPEG 缩略图。
func (p *Processor) Thumbnail(srcPath, fileUUID, storageDir, mime string) string {
	policy := p.currentPolicy()
	ctx, done, err := p.begin(policy)
	if err != nil {
		return ""
	}
	defer done()
	if strings.HasPrefix(mime, "video/") {
		return p.videoThumbnail(ctx, srcPath, fileUUID, storageDir, policy)
	}
	if !strings.HasPrefix(mime, "image/") {
		return ""
	}
	source, _, err := p.source(srcPath, policy)
	if err != nil {
		return ""
	}
	if source.animated {
		rel, err := filepath.Rel(p.uploadDir, srcPath)
		if err != nil || !filepath.IsLocal(rel) {
			return ""
		}
		return strings.TrimSuffix(p.urlPrefix, "/") + "/" + filepath.ToSlash(rel)
	}
	img := source.image
	if img.Bounds().Dx() > policy.ThumbnailWidth {
		img = imaging.Resize(img, policy.ThumbnailWidth, 0, imaging.Lanczos)
	}
	format, ext := imaging.JPEG, ".jpg"
	if !opaque(img) {
		format, ext = imaging.PNG, ".png"
	}
	buffer := &boundedBuffer{limit: policy.MaxOutputBytes}
	if err := imaging.Encode(buffer, img, format, imaging.JPEGQuality(policy.ThumbnailQuality)); err != nil {
		return ""
	}
	if ctx.Err() != nil {
		return ""
	}
	thumbName := fileUUID + "_thumb" + ext
	thumbDir := filepath.Join(p.uploadDir, storageDir)
	if err := os.MkdirAll(thumbDir, 0o755); err != nil {
		return ""
	}
	if err := os.WriteFile(filepath.Join(thumbDir, thumbName), buffer.Bytes(), 0o644); err != nil {
		return ""
	}
	return strings.TrimSuffix(p.urlPrefix, "/") + "/" + filepath.ToSlash(storageDir) + "/" + thumbName
}

func (p *Processor) videoThumbnail(ctx context.Context, srcPath, fileUUID, storageDir string, policy domainsettings.ImagePolicy) string {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		log.Warn().Msg("ffmpeg 未安装，跳过视频封面生成")
		return ""
	}
	thumbName := fileUUID + "_thumb.jpg"
	thumbDir := filepath.Join(p.uploadDir, storageDir)
	if err := os.MkdirAll(thumbDir, 0o755); err != nil {
		return ""
	}
	buffer := &boundedBuffer{limit: policy.MaxOutputBytes}
	// 第一帧常常是黑的，先取第 1 秒；不到 1 秒的视频取开头。
	for _, at := range []string{"1", "0"} {
		// 经管道限制输出，避免抽帧进程向缓存目录写入不受控文件。
		cmd := exec.CommandContext(ctx, "ffmpeg", "-v", "error", "-ss", at, "-i", srcPath, "-frames:v", "1", "-vf", "scale="+strconv.Itoa(policy.ThumbnailWidth)+":-1", "-f", "image2pipe", "-vcodec", "mjpeg", "-")
		cmd.Stdout = buffer
		if err := cmd.Run(); err != nil {
			log.Warn().Err(err).Msg("视频封面生成失败")
			return ""
		}
		if len(buffer.Bytes()) > 0 {
			break
		}
	}
	if len(buffer.Bytes()) == 0 {
		return ""
	}
	if err := os.WriteFile(filepath.Join(thumbDir, thumbName), buffer.Bytes(), 0o644); err != nil {
		return ""
	}
	return strings.TrimSuffix(p.urlPrefix, "/") + "/" + filepath.ToSlash(storageDir) + "/" + thumbName
}

func extFromMime(mime string) string {
	switch mime {
	case "image/jpeg":
		return ".jpg"
	case "image/png":
		return ".png"
	case "image/gif":
		return ".gif"
	case "image/webp":
		return ".webp"
	default:
		return ".bin"
	}
}

package mofubot

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"os/exec"
	"time"

	app "violet-api/internal/application/mofubot"
)

const (
	pictureTimeout = 20 * time.Second
	// smallPicture 以下的静态图不值得再压缩。
	smallPicture = 512 << 10
)

// Pictures 用 ffmpeg 压缩 MofuBot 发出的图片和语音。
type Pictures struct{}

var _ app.PictureCompressor = Pictures{}

// Compress 把 GIF 和较大的静态图转为 WebP，其他图片原样返回。
//
// 表情原图和生成的图片常有数 MB，跨站群聊的对端下载不完时只会显示占位文字。转换失败或没有变小时保留原图。
func (Pictures) Compress(ctx context.Context, mime string, data []byte) (string, []byte, error) {
	var input, output []string
	switch {
	case mime == "image/gif":
		input = []string{"-f", "gif"}
		output = []string{"-vf", "fps=12,scale='min(240,iw)':-1", "-loop", "0", "-c:v", "libwebp_anim", "-q:v", "55"}
	case (mime == "image/png" || mime == "image/jpeg") && len(data) > smallPicture:
		input = []string{"-f", "image2pipe"}
		output = []string{"-vf", "scale='min(2048,iw)':-1", "-frames:v", "1", "-c:v", "libwebp", "-q:v", "85"}
	default:
		return mime, data, nil
	}
	webp, err := ffmpeg(ctx, data, input, append(output, "-threads", "1", "-f", "webp"))
	if err != nil {
		return mime, data, err
	}
	if len(webp) >= len(data) {
		return mime, data, nil
	}
	if len(webp) < 12 || string(webp[:4]) != "RIFF" {
		return mime, data, errors.New("ffmpeg 没有输出 WebP")
	}
	// 管道不能回写，ffmpeg 会把文件长度留成 0。
	binary.LittleEndian.PutUint32(webp[4:], uint32(len(webp)-8)) // #nosec G115 -- 比输入小，不会溢出
	return "image/webp", webp, nil
}

// CompressVoice 把 wav 转为 mp3，其他格式原样返回。
//
// 合成服务多返回 wav，体积约为 mp3 的六倍。转换失败时保留原文件。
func (Pictures) CompressVoice(ctx context.Context, mime string, data []byte) (string, []byte, error) {
	if mime != "audio/wav" {
		return mime, data, nil
	}
	mp3, err := ffmpeg(ctx, data, []string{"-f", "wav"}, []string{"-ac", "1", "-c:a", "libmp3lame", "-b:a", "64k", "-f", "mp3"})
	if err != nil {
		return mime, data, err
	}
	if len(mp3) == 0 {
		return mime, data, errors.New("ffmpeg 没有输出 mp3")
	}
	return "audio/mpeg", mp3, nil
}

func ffmpeg(ctx context.Context, data []byte, input, output []string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, pictureTimeout)
	defer cancel()
	args := append(append([]string{"-v", "error"}, input...), "-i", "pipe:0")
	var out, stderr bytes.Buffer
	cmd := exec.CommandContext(ctx, "ffmpeg", append(append(args, output...), "pipe:1")...) // #nosec G204 -- 参数都是常量
	cmd.Stdin, cmd.Stdout, cmd.Stderr = bytes.NewReader(data), &out, &stderr
	if err := cmd.Run(); err != nil {
		return nil, errors.Join(err, errors.New(stderr.String()))
	}
	return out.Bytes(), nil
}

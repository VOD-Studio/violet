package linkpreview

import (
	"context"
	"time"

	"golang.org/x/sync/singleflight"

	domainlink "violet-api/internal/domain/linkpreview"
	"violet-api/internal/domain/shared"
)

// BilibiliVideo 只含公开资料；没有标题时仍可凭编号打开官方播放器。
type BilibiliVideo struct {
	ID         string `json:"id"`
	Title      string `json:"title,omitempty"`
	Owner      string `json:"owner,omitempty"`
	Duration   int    `json:"duration,omitempty"`   // 秒，所有分 P 总时长。
	ImageURL   string `json:"image_url,omitempty"`  // 仅本站已校验的封面。
	Page       int    `json:"page,omitempty"`       // 短链接携带的分 P，从 1 起。
	Start      int    `json:"start,omitempty"`      // 短链接携带的起播秒数。
	Restricted bool   `json:"restricted,omitempty"` // 上游明确拒绝公开访问时只提供原站入口。
}

type BilibiliSource interface {
	Expand(ctx context.Context, code string) (string, error)
	Video(ctx context.Context, id string) (video BilibiliVideo, cover string, err error)
	Related(ctx context.Context, id string) ([]BilibiliVideo, error)
}

type BilibiliService struct {
	source BilibiliSource
	covers CoverSaver
	group  singleflight.Group
}

func NewBilibiliService(source BilibiliSource, covers CoverSaver) *BilibiliService {
	return &BilibiliService{source: source, covers: covers}
}

// Resolve 合并同一分享的并发读取；一个会话关闭不取消其他读者正在等待的预览。
func (s *BilibiliService) Resolve(ctx context.Context, ref string) (BilibiliVideo, error) {
	code := domainlink.BilibiliShortCode(ref)
	if code == "" && !domainlink.ValidBilibiliID(ref) {
		return BilibiliVideo{}, shared.BadRequest("无效的 B 站视频编号或短链接")
	}
	result := s.group.DoChan(ref, func() (any, error) {
		work, cancel := context.WithTimeout(context.WithoutCancel(ctx), 12*time.Second)
		defer cancel()
		id, page, start := ref, 0, 0
		if code != "" {
			target, err := s.source.Expand(work, code)
			if err != nil {
				return nil, shared.Internal("B 站短链接暂不可用", err)
			}
			id, page, start = domainlink.BilibiliTarget(target)
			if id == "" {
				return nil, shared.NotFound("短链接对应的 B 站视频")
			}
		}
		video, cover, err := s.source.Video(work, id)
		if err != nil {
			video = BilibiliVideo{ID: id}
		} else if cover != "" && !video.Restricted && s.covers != nil {
			pageURL := "https://www.bilibili.com/video/" + video.ID
			video.ImageURL, _ = s.covers.Save(work, pageURL, cover)
		}
		video.Page, video.Start = page, start
		return video, nil
	})
	select {
	case <-ctx.Done():
		return BilibiliVideo{}, ctx.Err()
	case r := <-result:
		if r.Err != nil {
			return BilibiliVideo{}, r.Err
		}
		return r.Val.(BilibiliVideo), nil
	}
}

// Related 仅在用户打开播放器后调用，推荐不可用不影响当前视频。
func (s *BilibiliService) Related(ctx context.Context, id string) ([]BilibiliVideo, error) {
	if !domainlink.ValidBilibiliID(id) {
		return nil, shared.BadRequest("无效的 B 站视频编号")
	}
	videos, err := s.source.Related(ctx, id)
	if err != nil {
		return nil, shared.Internal("B 站相关推荐暂不可用", err)
	}
	return videos, nil
}

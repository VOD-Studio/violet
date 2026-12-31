package chat

import (
	"slices"
	"time"

	"violet-api/internal/domain/shared"
)

// VideoQuality 视频的一档清晰度。
type VideoQuality string

const (
	// VideoOriginal 没有压缩的原片。
	VideoOriginal VideoQuality = "original"
	// Video1080p 短边 1080 像素。
	Video1080p VideoQuality = "1080p"
	// Video720p 短边 720 像素。
	Video720p VideoQuality = "720p"
	// Video480p 短边 480 像素。
	Video480p VideoQuality = "480p"
)

// videoQualities 从清楚到省流量。
var videoQualities = []VideoQuality{VideoOriginal, Video1080p, Video720p, Video480p}

// videoPendingFor 发出后这么久还没传完的清晰度，当作发送者已经离开。
const videoPendingFor = 30 * time.Minute

// VideoRendition 视频消息的一档清晰度。
type VideoRendition struct {
	// Quality 是哪一档，同一条消息里不重复。
	Quality VideoQuality
	// MediaID 视频文件；nil 表示发送者还没传完。
	MediaID *shared.ID
}

// SetVideoQualities 登记视频消息有哪几档：第一档是随消息发出的，其余由发送者随后补上，只能比它更省流量。
func (m *Message) SetVideoQualities(qualities []VideoQuality) error {
	if len(qualities) < 2 {
		return nil
	}
	if m.messageType != MessageVideo || len(m.mediaIDs) != 1 {
		return shared.BadRequest("只有视频消息能分清晰度")
	}
	renditions := make([]VideoRendition, 0, len(qualities))
	previous := -1
	for i, quality := range qualities {
		rank := slices.Index(videoQualities, quality)
		if rank <= previous {
			return shared.BadRequest("视频清晰度无效")
		}
		previous = rank
		rendition := VideoRendition{Quality: quality}
		if i == 0 {
			rendition.MediaID = &m.mediaIDs[0]
		}
		renditions = append(renditions, rendition)
	}
	m.videoRenditions = renditions
	return nil
}

// VideoRenditions 返回随新消息一起保存的各档清晰度；从存储读取的消息不带。
func (m *Message) VideoRenditions() []VideoRendition { return m.videoRenditions }

// CopyVideoRenditions 让转发出去的消息带上已经传好的几档；只剩一档时不必分。
func (m *Message) CopyVideoRenditions(renditions []VideoRendition) {
	ready := make([]VideoRendition, 0, len(renditions))
	for _, rendition := range renditions {
		if rendition.MediaID != nil {
			ready = append(ready, rendition)
		}
	}
	if len(ready) > 1 {
		m.videoRenditions = ready
	}
}

// VisibleVideoRenditions 按从清楚到省流量排好能给人看的几档，去掉等了太久还没传完的。
func (m *Message) VisibleVideoRenditions(renditions []VideoRendition, now time.Time) []VideoRendition {
	expired := now.Sub(m.CreatedAt()) > videoPendingFor
	visible := make([]VideoRendition, 0, len(renditions))
	for _, quality := range videoQualities {
		for _, rendition := range renditions {
			if rendition.Quality == quality && (rendition.MediaID != nil || !expired) {
				visible = append(visible, rendition)
			}
		}
	}
	if len(visible) < 2 {
		return nil
	}
	return visible
}

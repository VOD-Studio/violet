package linkpreview

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	applp "violet-api/internal/application/linkpreview"
	"violet-api/internal/domain/shared"
)

type biliCover struct{ page, src string }

func (c *biliCover) Save(_ context.Context, page, src string) (string, error) {
	c.page, c.src = page, src
	return "/uploads/link-previews/example/cover.jpg", nil
}

func TestBilibiliShortLinkResolvesPublicVideo(t *testing.T) {
	var requests []string
	source := NewBilibiliSource()
	source.client.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		requests = append(requests, req.URL.String())
		if req.Header.Get("Cookie") != "" || req.Header.Get("Authorization") != "" {
			return nil, fmt.Errorf("unexpected credentials")
		}
		res := okHTMLResponse(req)
		if req.URL.Host == "b23.tv" {
			res.StatusCode = 302
			res.Header.Set("Location", "https://m.bilibili.com/video/av42/?p=2&t=75&share_source=copy")
		} else {
			res.Body = io.NopCloser(strings.NewReader(`{"code":0,"data":{"aid":42,"bvid":"BV1B7411m7LV","title":"演示","pic":"http://i0.hdslb.com/test.jpg","owner":{"name":"作者"},"duration":103}}`))
		}
		return res, nil
	})
	cover := &biliCover{}
	svc := applp.NewBilibiliService(source, cover)
	video, err := svc.Resolve(t.Context(), "b23.tv/abc")
	require.NoError(t, err)
	require.Equal(t, []string{"https://b23.tv/abc", "https://api.bilibili.com/x/web-interface/view?aid=42"}, requests)
	require.Equal(t, applp.BilibiliVideo{ID: "BV1B7411m7LV", Page: 2, Start: 75, Title: "演示", Owner: "作者", Duration: 103, ImageURL: "/uploads/link-previews/example/cover.jpg"}, video)
	require.Equal(t, "https://i0.hdslb.com/test.jpg", cover.src)
	require.Equal(t, "https://www.bilibili.com/video/BV1B7411m7LV", cover.page)
}

func TestBilibiliRejectsUntrustedTargets(t *testing.T) {
	source := NewBilibiliSource()
	calls := 0
	source.client.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		calls++
		res := okHTMLResponse(req)
		res.StatusCode = 302
		res.Header.Set("Location", "https://www.bilibili.com.example.org/video/BV1B7411m7LV")
		return res, nil
	})
	svc := applp.NewBilibiliService(source, nil)
	for _, ref := range []string{"", "av0", "BV1234", "b23.tv/abc?other=1", "b23.tv/a/b", "https://example.org"} {
		_, err := svc.Resolve(t.Context(), ref)
		require.True(t, shared.IsDomainError(err, shared.CodeBadRequest))
		_, err = svc.Related(t.Context(), ref)
		require.True(t, shared.IsDomainError(err, shared.CodeBadRequest))
	}
	require.Zero(t, calls)
	_, err := svc.Resolve(t.Context(), "b23.tv/abc")
	require.True(t, shared.IsDomainError(err, shared.CodeNotFound))
	require.Equal(t, 1, calls)
}

func TestBilibiliDistinguishesRestrictedFromOffline(t *testing.T) {
	const id = "BV1B7411m7LV"
	for _, tc := range []struct {
		body       string
		restricted bool
	}{
		{`{"code":-403}`, true}, {`{"code":62012}`, true}, {`{"code":0,"data":{"state":-1,"title":"私有"}}`, true},
		{`{"code":0,"data":{"bvid":"BV1B7411m7LZ","title":"另一个视频"}}`, false}, {"", false},
	} {
		source := NewBilibiliSource()
		source.client.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
			if tc.body == "" {
				return nil, io.EOF
			}
			res := okHTMLResponse(req)
			res.Body = io.NopCloser(strings.NewReader(tc.body))
			return res, nil
		})
		video, err := applp.NewBilibiliService(source, nil).Resolve(t.Context(), id)
		require.NoError(t, err)
		require.Equal(t, applp.BilibiliVideo{ID: id, Restricted: tc.restricted}, video)
	}
}

func TestBilibiliRelatedOnlyDistinctPublicVideos(t *testing.T) {
	source := NewBilibiliSource()
	source.client.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		require.Equal(t, "https://api.bilibili.com/x/web-interface/archive/related?bvid=BV1B7411m7LV", req.URL.String())
		ids := []int{1, 1, 2, 3, 4, 5, 6}
		items := make([]string, 0, 3+len(ids))
		items = append(items, `{"bvid":"BV1B7411m7LV","title":"当前"}`, `{"bvid":"BV1B7411m7LX","state":-4,"title":"未公开"}`, `{"bvid":"bad","title":"无效"}`)
		for _, i := range ids {
			items = append(items, fmt.Sprintf(`{"bvid":"BV1B7411m7L%d","title":"推荐%d","pic":"https://example.org/img"}`, i, i))
		}
		res := okHTMLResponse(req)
		res.Body = io.NopCloser(strings.NewReader(`{"code":0,"data":[` + strings.Join(items, ",") + `]}`))
		return res, nil
	})
	videos, err := applp.NewBilibiliService(source, nil).Related(t.Context(), "BV1B7411m7LV")
	require.NoError(t, err)
	require.Len(t, videos, 5)
	for i, video := range videos {
		require.Equal(t, fmt.Sprintf("推荐%d", i+1), video.Title)
		require.Empty(t, video.ImageURL)
	}
}

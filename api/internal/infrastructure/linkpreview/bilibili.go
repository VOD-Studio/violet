package linkpreview

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	applp "violet-api/internal/application/linkpreview"
	domainlink "violet-api/internal/domain/linkpreview"
	"violet-api/internal/infrastructure/ssrf"
)

// BilibiliSource 与表情同步客户端隔离；不持有账号凭据，也不转发浏览器的请求头。
type BilibiliSource struct{ client *http.Client }

func NewBilibiliSource() *BilibiliSource {
	return &BilibiliSource{client: &http.Client{
		Transport: newSafeTransport(), Timeout: 5 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

func (s *BilibiliSource) get(ctx context.Context, target string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Violet-LinkPreview/1.0 (+https://xunrua.top)")
	return s.client.Do(req)
}

func (s *BilibiliSource) Expand(ctx context.Context, code string) (string, error) {
	res, err := s.get(ctx, "https://b23.tv/"+url.PathEscape(code))
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode < 300 || res.StatusCode >= 400 {
		return "", errors.New("哔哩哔哩短链接没有跳转")
	}
	location, err := res.Location()
	if err != nil {
		return "", err
	}
	return location.String(), nil
}

type biliArchive struct {
	BVID     string `json:"bvid"`
	Aid      int64  `json:"aid"`
	Title    string `json:"title"`
	Pic      string `json:"pic"`
	Duration int    `json:"duration"`
	State    int    `json:"state"`
	Owner    struct {
		Name string `json:"name"`
	} `json:"owner"`
}

func (a biliArchive) matches(id string) bool {
	return a.BVID == id || "av"+strconv.FormatInt(a.Aid, 10) == id
}

func (a biliArchive) video() applp.BilibiliVideo {
	return applp.BilibiliVideo{ID: a.BVID, Title: strings.TrimSpace(a.Title), Owner: a.Owner.Name, Duration: a.Duration}
}

var errRestricted = errors.New("视频未公开或不可用")

func (s *BilibiliSource) query(ctx context.Context, path, id string, data any) error {
	param := "bvid=" + id
	if aid, ok := strings.CutPrefix(id, "av"); ok {
		param = "aid=" + aid
	}
	res, err := s.get(ctx, "https://api.bilibili.com/x/web-interface/"+path+"?"+param)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("哔哩哔哩接口状态 %d", res.StatusCode)
	}
	var response struct {
		Code *int            `json:"code"`
		Data json.RawMessage `json:"data"`
	}
	if err := json.NewDecoder(ssrf.LimitBody(res.Body, maxHTMLBytes)).Decode(&response); err != nil {
		return err
	}
	if response.Code == nil {
		return errors.New("缺少 B 站响应状态")
	}
	switch *response.Code {
	case 0:
		return json.Unmarshal(response.Data, data)
	case -403, -404, 62002, 62004, 62012:
		return errRestricted
	default:
		return fmt.Errorf("哔哩哔哩接口错误 %d", *response.Code)
	}
}

func (s *BilibiliSource) Video(ctx context.Context, id string) (applp.BilibiliVideo, string, error) {
	var a biliArchive
	err := s.query(ctx, "view", id, &a)
	if errors.Is(err, errRestricted) || (err == nil && a.State != 0) {
		return applp.BilibiliVideo{ID: id, Restricted: true}, "", nil
	}
	if err != nil {
		return applp.BilibiliVideo{}, "", err
	}
	if !domainlink.ValidBilibiliID(a.BVID) || !a.matches(id) {
		return applp.BilibiliVideo{}, "", errors.New("视频编号不匹配")
	}
	cover := ""
	if u, err := url.Parse(a.Pic); err == nil && u.User == nil && strings.HasSuffix(u.Host, ".hdslb.com") && (u.Scheme == "http" || u.Scheme == "https" || u.Scheme == "") {
		u.Scheme = "https"
		cover = u.String()
	}
	return a.video(), cover, nil
}

func (s *BilibiliSource) Related(ctx context.Context, id string) ([]applp.BilibiliVideo, error) {
	var list []biliArchive
	if err := s.query(ctx, "archive/related", id, &list); err != nil {
		return nil, err
	}
	const limit = 5
	videos := make([]applp.BilibiliVideo, 0, limit)
	seen := make(map[string]bool, limit)
	for _, a := range list {
		if a.State != 0 || a.matches(id) || seen[a.BVID] || !domainlink.ValidBilibiliID(a.BVID) || strings.TrimSpace(a.Title) == "" {
			continue
		}
		seen[a.BVID] = true
		videos = append(videos, a.video())
		if len(videos) == limit {
			break
		}
	}
	return videos, nil
}

package connect

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/netip"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/outbound"
	"github.com/VOD-Studio/mofubot/internal/store"
)

const (
	maxIcon     = 128 << 10
	iconTries   = 3
	iconTimeout = 12 * time.Second
	keepIcon    = 30 * 24 * time.Hour
	// keepMissing 是取不到图标时隔多久再试。
	keepMissing = 24 * time.Hour
)

// Icon 是一个网站的图标。
type Icon struct {
	MIME string
	Data []byte
}

// Met 记下回答里出现过的网站，之后才能取它们的图标。
func (s *Service) Met(ctx context.Context, sources ...assistant.Source) {
	for _, v := range sources {
		host := siteHost(v.URL)
		if host == "" {
			continue
		}
		if _, err := s.db.Write.ExecContext(ctx, `INSERT INTO site_icons (host) VALUES (?) ON CONFLICT DO NOTHING`, host); err != nil {
			slog.Warn("记录来源网站失败", "error", err)
			return
		}
	}
}

// siteHost 返回网址里的域名，不是普通的公开网站时为空。
func siteHost(address string) string {
	u, err := url.Parse(address)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Port() != "" {
		return ""
	}
	host := strings.ToLower(u.Hostname())
	if _, err := netip.ParseAddr(host); err == nil || !strings.Contains(host, ".") || len(host) > 253 {
		return ""
	}
	return host
}

// Icon 返回网站的图标，没见过这个网站或取不到时返回 store.ErrNotFound。
func (s *Service) Icon(ctx context.Context, host string) (Icon, error) {
	host = strings.ToLower(host)
	icon, fresh, err := s.savedIcon(ctx, host)
	if err != nil || fresh {
		return icon, err
	}
	select {
	case s.icons <- struct{}{}:
		defer func() { <-s.icons }()
	case <-ctx.Done():
		return Icon{}, ctx.Err()
	}
	// 排队时可能已经有人取好了。
	if icon, fresh, err = s.savedIcon(ctx, host); err != nil || fresh {
		return icon, err
	}
	// 页面可能中途关掉，取到的结果仍然留给下一个人。
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), iconTimeout)
	defer cancel()
	got, err := s.web.icon(ctx, &url.URL{Scheme: "https", Host: host, Path: "/"})
	if err != nil {
		slog.Info("没有取到网站图标", "host", host, "error", err)
		got = icon // 旧的还能用
	}
	if _, err := s.db.Write.ExecContext(ctx, `UPDATE site_icons SET mime = ?, data = ?, fetched_at = ? WHERE host = ?`, got.MIME, got.Data, time.Now().Unix(), host); err != nil {
		return Icon{}, err
	}
	if len(got.Data) == 0 {
		return Icon{}, store.ErrNotFound
	}
	return got, nil
}

// savedIcon 读取保存的图标。fresh 表示不用再取，这时没有图标会返回 store.ErrNotFound。
func (s *Service) savedIcon(ctx context.Context, host string) (icon Icon, fresh bool, err error) {
	var at int64
	err = s.db.Read.QueryRowContext(ctx, `SELECT mime, data, fetched_at FROM site_icons WHERE host = ?`, host).Scan(&icon.MIME, &icon.Data, &at)
	if errors.Is(err, sql.ErrNoRows) {
		return icon, false, store.ErrNotFound
	}
	if err != nil {
		return icon, false, err
	}
	age := time.Since(time.Unix(at, 0))
	if len(icon.Data) == 0 {
		if age < keepMissing {
			return icon, true, store.ErrNotFound
		}
		return icon, false, nil
	}
	return icon, age < keepIcon, nil
}

// icon 找出首页声明的图标，没有声明时试 /favicon.ico。
func (f *fetcher) icon(ctx context.Context, home *url.URL) (Icon, error) {
	var found []string
	if body, at, err := f.get(ctx, home.String(), "text/html", maxPage); err == nil {
		found, home = declaredIcons(body, at), at
	}
	found = found[:min(len(found), iconTries)]
	if fallback := home.ResolveReference(&url.URL{Path: "/favicon.ico"}).String(); !slices.Contains(found, fallback) {
		found = append(found, fallback)
	}
	var last error
	for _, address := range found {
		body, _, err := f.get(ctx, address, "image/*", maxIcon)
		if err != nil {
			last = err
			continue
		}
		if mime := iconType(body); mime != "" {
			return Icon{mime, body}, nil
		}
		last = errors.New("不是能显示的图片")
	}
	return Icon{}, last
}

func (f *fetcher) get(ctx context.Context, address, accept string, limit int64) ([]byte, *url.URL, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", accept)
	resp, err := outbound.Do(f.client, req)
	if err != nil {
		return nil, nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, nil, errors.New("HTTP " + resp.Status)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err == nil && int64(len(body)) > limit {
		err = errors.New("内容太大")
	}
	return body, resp.Request.URL, err
}

// declaredIcons 列出网页声明的图标，适合小尺寸显示的在前。
func declaredIcons(page []byte, base *url.URL) []string {
	type candidate struct {
		address string
		rank    int
	}
	var list []candidate
	z := html.NewTokenizer(bytes.NewReader(page))
	for {
		kind := z.Next()
		if kind == html.ErrorToken {
			break
		}
		if kind != html.StartTagToken && kind != html.SelfClosingTagToken {
			continue
		}
		t := z.Token()
		if t.DataAtom == atom.Body {
			break
		}
		if t.DataAtom != atom.Link {
			continue
		}
		var rel, href, sizes string
		for _, a := range t.Attr {
			switch a.Key {
			case "rel":
				rel = strings.ToLower(a.Val)
			case "href":
				href = strings.TrimSpace(a.Val)
			case "sizes":
				sizes = strings.ToLower(a.Val)
			}
		}
		rels := strings.Fields(rel)
		touch := slices.Contains(rels, "apple-touch-icon")
		if href == "" || (!touch && !slices.Contains(rels, "icon")) {
			continue
		}
		u, err := base.Parse(href)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
			continue
		}
		list = append(list, candidate{u.String(), iconRank(sizes, touch)})
	}
	slices.SortStableFunc(list, func(a, b candidate) int { return a.rank - b.rank })
	out := make([]string, len(list))
	for i, c := range list {
		out[i] = c.address
	}
	return out
}

// iconRank 越小越合适：32 到 96 像素最好，太小会糊，太大浪费。
func iconRank(sizes string, touch bool) int {
	first, _, _ := strings.Cut(sizes, " ")
	width, _, _ := strings.Cut(first, "x")
	n, err := strconv.Atoi(width)
	switch {
	case err == nil && n >= 32 && n <= 96:
		return 0
	case touch:
		return 3
	case err == nil && n < 32:
		return 2
	}
	return 1
}

// iconType 按内容判断图片格式，不相信对方声明的类型。
func iconType(body []byte) string {
	switch kind := http.DetectContentType(body); kind {
	case "image/png", "image/gif", "image/jpeg", "image/webp", "image/x-icon":
		return kind
	}
	head := bytes.ToLower(body[:min(len(body), 1024)])
	if bytes.Contains(head, []byte("<svg")) && !bytes.Contains(head, []byte("<html")) {
		return "image/svg+xml"
	}
	return ""
}

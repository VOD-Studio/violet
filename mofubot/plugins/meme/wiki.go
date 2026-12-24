package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

const (
	origin = "https://cnmeme.wiki"
	// maxQuery 是接口接受的查询长度。
	maxQuery  = 80
	maxBody   = 2 << 20
	keep      = 500
	keepFound = 6 * time.Hour
	keepNone  = 10 * time.Minute
	// restFor 是接口要求放慢之后停止查询的时间。
	restFor = time.Minute
)

// 这些话会直接发给对方看，不带地址和技术细节。
var (
	errBusy = errors.New("梗 Wiki 现在忙不过来，过一会儿再查")
	errDown = errors.New("梗 Wiki 暂时连不上，过一会儿再查")
)

// entry 是一个词条，Body 只有详情里才有。
type entry struct {
	Slug     string   `json:"slug"`
	Title    string   `json:"title"`
	Summary  string   `json:"summary"`
	Tags     []string `json:"tags"`
	Aliases  []string `json:"aliases"`
	Keywords []string `json:"keywords"`
	Body     string   `json:"content_html"`
}

func (e entry) address() string { return origin + "/entry/" + url.PathEscape(e.Slug) }

// named 判断词条说的就是 word，而不只是提到了它。
func (e entry) named(word string) bool {
	same := func(s string) bool { return strings.EqualFold(strings.TrimSpace(s), word) }
	return same(e.Title) || slices.ContainsFunc(e.Aliases, same)
}

type cached struct {
	body  []byte
	until time.Time
}

// wiki 查询梗 Wiki 的公开接口。它要求控制频率并缓存结果，因此同一个词短时间内只问一次。
type wiki struct {
	base   string
	client *http.Client
	slots  chan struct{}

	mu    sync.Mutex
	cache map[string]cached
	rest  time.Time
}

func newWiki(base string) *wiki {
	return &wiki{base: base, client: &http.Client{Timeout: 10 * time.Second}, slots: make(chan struct{}, 2), cache: map[string]cached{}}
}

// search 按名称、别名、关键词和正文查找，word 为空时返回最近更新的词条。
func (w *wiki) search(ctx context.Context, word string, limit int) ([]entry, error) {
	if r := []rune(word); len(r) > maxQuery {
		word = string(r[:maxQuery])
	}
	var out struct {
		Items []entry `json:"items"`
	}
	err := w.get(ctx, "/api/v1/public/memes?"+url.Values{"q": {word}, "limit": {fmt.Sprint(limit)}}.Encode(), &out, func() bool { return word != "" && len(out.Items) > 0 })
	return out.Items, err
}

func (w *wiki) read(ctx context.Context, slug string) (entry, error) {
	var out struct {
		Item entry `json:"item"`
	}
	err := w.get(ctx, "/api/v1/public/memes/"+url.PathEscape(slug), &out, func() bool { return true })
	return out.Item, err
}

// get 读取一个地址，lasting 判断结果能否长期保留。
func (w *wiki) get(ctx context.Context, path string, out any, lasting func() bool) error {
	w.mu.Lock()
	c, rest := w.cache[path], w.rest
	w.mu.Unlock()
	if now := time.Now(); now.Before(c.until) {
		return json.Unmarshal(c.body, out)
	} else if now.Before(rest) {
		return errBusy
	}
	select {
	case w.slots <- struct{}{}:
		defer func() { <-w.slots }()
	case <-ctx.Done():
		return ctx.Err()
	}
	body, err := w.fetch(ctx, path)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(body, out); err != nil {
		slog.Warn("梗 Wiki 返回的内容看不懂", "error", err)
		return errDown
	}
	life := keepNone
	if lasting() {
		life = keepFound
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if len(w.cache) >= keep {
		clear(w.cache)
	}
	w.cache[path] = cached{body, time.Now().Add(life)}
	return nil
}

func (w *wiki) fetch(ctx context.Context, path string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, w.base+path, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "MofuBotMemePlugin/1.0")
	resp, err := w.client.Do(req)
	if err != nil {
		slog.Warn("连不上梗 Wiki", "error", err)
		return nil, errDown
	}
	defer func() { _ = resp.Body.Close() }()
	switch {
	case resp.StatusCode == http.StatusTooManyRequests:
		w.mu.Lock()
		w.rest = time.Now().Add(restFor)
		w.mu.Unlock()
		return nil, errBusy
	case resp.StatusCode != http.StatusOK:
		slog.Warn("梗 Wiki 没有正常回答", "status", resp.StatusCode)
		return nil, errDown
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBody))
	if err != nil {
		slog.Warn("读取梗 Wiki 的回答时断开了", "error", err)
		return nil, errDown
	}
	return body, nil
}

var (
	hidden = regexp.MustCompile(`(?is)<(script|style)\b.*?</(script|style)>`)
	breaks = regexp.MustCompile(`(?i)</(p|h\d|li|tr|div|blockquote)>|<br\s*/?>`)
	tags   = regexp.MustCompile(`<[^>]*>`)
	blanks = regexp.MustCompile(`\s*\n\s*`)
)

// plain 把词条正文变成纯文字。
func plain(body string) string {
	body = breaks.ReplaceAllString(hidden.ReplaceAllString(body, ""), "\n")
	return strings.TrimSpace(blanks.ReplaceAllString(html.UnescapeString(tags.ReplaceAllString(body, "")), "\n"))
}

func clip(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return strings.TrimSpace(string(r[:n])) + "…"
	}
	return s
}

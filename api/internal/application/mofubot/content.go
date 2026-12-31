package mofubot

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/rs/zerolog/log"
)

const (
	pushBatch = 50
	// maxPages 防止分页接口异常时无限读取。
	maxPages = 400
	// maxBody 与接入协议的单份正文上限一致。
	maxBody = 512 << 10
)

// entry 一份待核对的内容。load 只在 MofuBot 需要时读取正文。
type entry struct {
	revision string
	load     func(ctx context.Context) (*Document, error)
}

// Sync 核对全部公开内容并推送变化的部分。
//
// 内容一律以访客身份从公开接口读取，因此草稿、隐藏内容和仅登录可见的内容
// 不会进入清单，内容下架后也会随清单一起移除。
// 任何一类读取失败都会放弃本次核对，避免把读不到误当成已下架。
func (s *Service) Sync(ctx context.Context) error {
	entries := map[string]entry{}
	for _, collect := range []func(context.Context, map[string]entry) error{
		s.collectPosts, s.collectNotes, s.collectDiaries, s.collectTweets, s.collectSeries, s.collectGalleries,
		s.collectProjects, s.collectAnnouncements, s.collectPersona, s.collectFriendLinks, s.collectSite,
	} {
		if err := collect(ctx, entries); err != nil {
			return err
		}
	}
	revisions := make(map[string]string, len(entries))
	for id, e := range entries {
		revisions[id] = e.revision
	}
	missing, err := s.client.Reconcile(ctx, revisions)
	if err != nil {
		return err
	}
	for start := 0; start < len(missing); start += pushBatch {
		var docs []Document
		for _, id := range missing[start:min(start+pushBatch, len(missing))] {
			e, ok := entries[id]
			if !ok {
				continue
			}
			doc, err := e.load(ctx)
			if err != nil {
				return err
			}
			if doc == nil { // 列出之后刚被下架
				continue
			}
			doc.ID, doc.Revision = id, e.revision
			if doc.Body = strings.ToValidUTF8(doc.Body, ""); len(doc.Body) > maxBody {
				doc.Body = strings.ToValidUTF8(doc.Body[:maxBody], "")
			}
			docs = append(docs, *doc)
		}
		if len(docs) == 0 {
			continue
		}
		if err := s.client.Push(ctx, docs); err != nil {
			return err
		}
	}
	if len(missing) > 0 {
		log.Info().Int("total", len(entries)).Int("pushed", len(missing)).Msg("MofuBot 内容已更新")
	}
	return nil
}

func ready(doc Document) entry {
	raw, _ := json.Marshal(doc)
	return entry{revision: digest(raw), load: func(context.Context) (*Document, error) { return &doc, nil }}
}

func digest(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:12])
}

type listMeta struct {
	Pagination struct {
		HasMore    bool   `json:"has_more"`
		NextCursor string `json:"next_cursor"`
		TotalPages int    `json:"total_pages"`
	} `json:"pagination"`
}

// get 以访客身份读取公开接口。found 为 false 表示内容不存在。
func (s *Service) get(ctx context.Context, path string, query url.Values, out any) (found bool, meta listMeta, err error) {
	resp, err := s.dispatcher.Do(ctx, Request{Method: http.MethodGet, Path: path, Query: query})
	if err != nil {
		return false, meta, err
	}
	if resp.Status == http.StatusNotFound {
		return false, meta, nil
	}
	if resp.Status != http.StatusOK {
		return false, meta, fmt.Errorf("读取 %s: HTTP %d", path, resp.Status)
	}
	body := struct {
		Data any      `json:"data"`
		Meta listMeta `json:"meta"`
	}{Data: out}
	if err := json.Unmarshal(resp.Body, &body); err != nil {
		return false, meta, fmt.Errorf("解析 %s: %w", path, err)
	}
	return true, body.Meta, nil
}

// read 读取必定存在的接口。列表缺失若当成空列表，MofuBot 会删掉这一类的全部内容。
func (s *Service) read(ctx context.Context, path string, query url.Values, out any) (listMeta, error) {
	found, meta, err := s.get(ctx, path, query, out)
	if err == nil && !found {
		err = fmt.Errorf("读取 %s: HTTP %d", path, http.StatusNotFound)
	}
	return meta, err
}

// each 读完一个分页接口，兼容页码与游标两种分页。
func each[T any](ctx context.Context, s *Service, path string, query url.Values, limit int, visit func(T)) error {
	if query == nil {
		query = url.Values{}
	}
	query.Set("limit", strconv.Itoa(limit))
	for page := 1; page <= maxPages; page++ {
		var items []T
		meta, err := s.read(ctx, path, query, &items)
		if err != nil {
			return err
		}
		for _, item := range items {
			visit(item)
		}
		switch {
		case meta.Pagination.NextCursor != "" && meta.Pagination.HasMore:
			query.Set("cursor", meta.Pagination.NextCursor)
		case page < meta.Pagination.TotalPages:
			query.Set("page", strconv.Itoa(page+1))
		default:
			return nil
		}
	}
	return fmt.Errorf("%s 的分页超过 %d 页", path, maxPages)
}

type siteSettings struct {
	Name      string `json:"site_name"`
	URL       string `json:"site_url"`
	Bio       string `json:"bio"`
	TechStack string `json:"tech_stack"`
}

func (s *Service) settings(ctx context.Context) (*siteSettings, error) {
	var settings siteSettings
	if _, err := s.read(ctx, "/settings", nil, &settings); err != nil {
		return nil, err
	}
	if settings.Name == "" {
		settings.Name = "Violet"
	}
	return &settings, nil
}

// page 返回站内页面地址。使用相对路径，聊天窗口会按当前站点打开。
func page(prefix, id string) string { return prefix + url.PathEscape(id) }

func (s *Service) collectPosts(ctx context.Context, out map[string]entry) error {
	type post struct {
		ID          string    `json:"id"`
		Slug        string    `json:"slug"`
		Title       string    `json:"title"`
		Excerpt     string    `json:"excerpt"`
		Tags        []string  `json:"tags"`
		PublishedAt string    `json:"published_at"`
		UpdatedAt   time.Time `json:"updated_at"`
		Series      *struct {
			Title string `json:"title"`
		} `json:"series"`
	}
	return each(ctx, s, "/posts", nil, 50, func(p post) {
		raw, _ := json.Marshal(p)
		out["post:"+p.ID] = entry{revision: digest(raw), load: func(ctx context.Context) (*Document, error) {
			var detail struct {
				ContentMD   string `json:"content_md"`
				ContentHTML string `json:"content_html"`
			}
			found, _, err := s.get(ctx, "/posts/"+url.PathEscape(p.Slug), nil, &detail)
			if err != nil || !found {
				return nil, err
			}
			body := detail.ContentMD
			if strings.TrimSpace(body) == "" {
				body = htmlToText(detail.ContentHTML)
			}
			doc := &Document{Type: "post", TypeLabel: "文章", Title: p.Title, Summary: p.Excerpt, Body: body,
				URL: page("/blog/", p.Slug), Tags: p.Tags, UpdatedAt: p.UpdatedAt, Metadata: metadata("发布时间", p.PublishedAt)}
			if p.Series != nil {
				doc.Metadata["所属系列"] = p.Series.Title
			}
			return doc, nil
		}}
	})
}

func (s *Service) collectNotes(ctx context.Context, out map[string]entry) error {
	type note struct {
		ID          string    `json:"id"`
		Title       string    `json:"title"`
		ContentHTML string    `json:"content_html"`
		Tags        []string  `json:"tags"`
		PublishedAt time.Time `json:"published_at"`
		Project     *struct {
			Title string `json:"title"`
		} `json:"project"`
		Pitfall *struct {
			Symptom string `json:"symptom"`
			Cause   string `json:"cause"`
			Remedy  string `json:"remedy"`
			Code    string `json:"code"`
		} `json:"pitfall"`
	}
	return each(ctx, s, "/notes", nil, 50, func(n note) {
		body := htmlToText(n.ContentHTML)
		if p := n.Pitfall; p != nil {
			body = join(body, labeled("现象", p.Symptom), labeled("根因", p.Cause), labeled("修法", p.Remedy), labeled("代码", p.Code))
		}
		doc := Document{Type: "note", TypeLabel: "手记", Title: n.Title, Body: body, URL: page("/journal/", n.ID), Tags: n.Tags, UpdatedAt: n.PublishedAt, Metadata: map[string]string{}}
		if doc.Title == "" {
			doc.Title = truncate(strings.SplitN(body, "\n", 2)[0], 40)
		}
		if n.Project != nil {
			doc.Metadata["项目"] = n.Project.Title
		}
		out["note:"+n.ID] = ready(doc)
	})
}

func (s *Service) collectDiaries(ctx context.Context, out map[string]entry) error {
	type diary struct {
		ID          string    `json:"id"`
		DiaryDate   string    `json:"diary_date"`
		Title       string    `json:"title"`
		ContentMD   string    `json:"content_md"`
		ContentHTML string    `json:"content_html"`
		Mood        string    `json:"mood"`
		Author      struct {
			DisplayName string `json:"display_name"`
			Username    string `json:"username"`
		} `json:"author"`
		CreatedAt time.Time `json:"created_at"`
	}
	return each(ctx, s, "/diaries", nil, 50, func(d diary) {
		body := strings.TrimSpace(d.ContentMD)
		if body == "" {
			body = htmlToText(d.ContentHTML)
		}
		title := strings.TrimSpace(d.Title)
		if title == "" {
			title = d.DiaryDate + " 日记"
		}
		author := d.Author.DisplayName
		if author == "" {
			author = d.Author.Username
		}
		meta := metadata("日期", d.DiaryDate)
		if d.Mood != "" {
			meta["心情"] = d.Mood
		}
		out["diary:"+d.ID] = ready(Document{
			Type:      "diary",
			TypeLabel: "莫芙日记",
			Title:     title,
			Body:      body,
			URL:       page("/diary/", d.ID),
			Author:    author,
			UpdatedAt: d.CreatedAt,
			Metadata:  meta,
		})
	})
}

func (s *Service) collectTweets(ctx context.Context, out map[string]entry) error {
	type external struct {
		Snapshot *struct {
			Text string `json:"text"`
		} `json:"snapshot"`
	}
	type tweet struct {
		ID        string    `json:"id"`
		Content   string    `json:"content"`
		CreatedAt time.Time `json:"created_at"`
		Hidden    bool      `json:"hidden"`
		Author    struct {
			Username string `json:"username"`
		} `json:"author"`
		External  *external `json:"external_tweet"`
		LinkCards []struct {
			Title string `json:"title"`
		} `json:"link_cards"`
	}
	return each(ctx, s, "/tweets", nil, 100, func(t tweet) {
		if t.Hidden {
			return
		}
		body := t.Content
		if t.External != nil && t.External.Snapshot != nil {
			body = join(body, labeled("转载原文", t.External.Snapshot.Text))
		}
		for _, card := range t.LinkCards {
			body = join(body, labeled("链接", card.Title))
		}
		if strings.TrimSpace(body) == "" {
			return // 只有图片的推文没有可检索的文字
		}
		out["tweet:"+t.ID] = ready(Document{Type: "tweet", TypeLabel: "推文", Title: t.Author.Username + "的推文：" + truncate(strings.Join(strings.Fields(body), " "), 30),
			Body: body, URL: page("/tweets/", t.ID), Author: t.Author.Username, UpdatedAt: t.CreatedAt})
	})
}

func (s *Service) collectSeries(ctx context.Context, out map[string]entry) error {
	type chapter struct {
		No    int    `json:"chapter_no"`
		Title string `json:"title"`
	}
	type item struct {
		ID          string `json:"id"`
		Slug        string `json:"slug"`
		Title       string `json:"title"`
		Description string `json:"description"`
	}
	var list []item
	if err := each(ctx, s, "/series", nil, 100, func(v item) { list = append(list, v) }); err != nil {
		return err
	}
	for _, v := range list {
		var detail struct {
			UpdatedAt time.Time `json:"updated_at"`
			Root      []chapter `json:"root_chapters"`
			Sections  []struct {
				Section struct {
					Title string `json:"title"`
				} `json:"section"`
				Chapters []chapter `json:"chapters"`
			} `json:"sections"`
		}
		found, _, err := s.get(ctx, "/series/"+url.PathEscape(v.Slug), nil, &detail)
		if err != nil {
			return err
		}
		if !found {
			continue
		}
		var b strings.Builder
		b.WriteString(v.Description + "\n\n章节：\n")
		write := func(chapters []chapter) {
			for _, c := range chapters {
				fmt.Fprintf(&b, "- 第 %d 章 %s\n", c.No, c.Title)
			}
		}
		write(detail.Root)
		for _, section := range detail.Sections {
			b.WriteString("\n" + section.Section.Title + "\n")
			write(section.Chapters)
		}
		out["series:"+v.ID] = ready(Document{Type: "series", TypeLabel: "系列", Title: v.Title, Summary: v.Description, Body: b.String(), URL: page("/blog/series/", v.Slug), UpdatedAt: detail.UpdatedAt})
	}
	return nil
}

func (s *Service) collectGalleries(ctx context.Context, out map[string]entry) error {
	type gallery struct {
		ID          string    `json:"id"`
		Slug        string    `json:"slug"`
		Title       string    `json:"title"`
		Summary     string    `json:"summary"`
		Location    string    `json:"location"`
		PublishedAt time.Time `json:"published_at"`
		Items       []struct {
			Caption string `json:"caption"`
			Alt     string `json:"alt_text"`
		} `json:"items"`
	}
	return each(ctx, s, "/galleries", nil, 50, func(g gallery) {
		body := join(g.Summary, labeled("地点", g.Location), fmt.Sprintf("共 %d 张图片", len(g.Items)))
		for _, item := range g.Items {
			body = join(body, strings.TrimSpace(item.Caption+" "+item.Alt))
		}
		out["gallery:"+g.ID] = ready(Document{Type: "gallery", TypeLabel: "图集", Title: g.Title, Summary: g.Summary, Body: body, URL: page("/galleries/", g.Slug), UpdatedAt: g.PublishedAt})
	})
}

func (s *Service) collectProjects(ctx context.Context, out map[string]entry) error {
	type project struct {
		ID          string    `json:"id"`
		Slug        string    `json:"slug"`
		Title       string    `json:"title"`
		Description string    `json:"description"`
		Status      string    `json:"status"`
		TechStack   []string  `json:"tech_stack"`
		GithubURL   string    `json:"github_url"`
		DocsURL     string    `json:"docs_url"`
		URL         string    `json:"url"`
		CreatedAt   time.Time `json:"created_at"`
	}
	var projects []project
	if err := each(ctx, s, "/projects", nil, 100, func(p project) { projects = append(projects, p) }); err != nil {
		return err
	}
	for _, p := range projects {
		body := join(p.Description, labeled("状态", p.Status), labeled("技术栈", strings.Join(p.TechStack, "、")),
			labeled("代码仓库", p.GithubURL), labeled("文档", p.DocsURL), labeled("网址", p.URL))
		out["project:"+p.ID] = ready(Document{Type: "project", TypeLabel: "项目", Title: p.Title, Summary: p.Description, Body: body, URL: page("/projects/", p.Slug), Tags: p.TechStack, UpdatedAt: p.CreatedAt})
	}
	return nil
}

func (s *Service) collectAnnouncements(ctx context.Context, out map[string]entry) error {
	var list []struct {
		ID        json.Number `json:"id"`
		Title     string      `json:"title"`
		ContentMD string      `json:"content_md"`
		Content   string      `json:"content"`
		StartTime *time.Time  `json:"start_time"`
		CreatedAt time.Time   `json:"created_at"`
	}
	if _, err := s.read(ctx, "/announcements", nil, &list); err != nil {
		return err
	}
	for _, a := range list {
		body, updated := a.ContentMD, a.CreatedAt
		if body == "" {
			body = a.Content
		}
		if a.StartTime != nil {
			updated = *a.StartTime
		}
		out["announcement:"+a.ID.String()] = ready(Document{Type: "announcement", TypeLabel: "公告", Title: a.Title, Body: body, URL: page("/announcements/", a.ID.String()), UpdatedAt: updated})
	}
	return nil
}

func (s *Service) collectPersona(ctx context.Context, out map[string]entry) error {
	var p struct {
		Name        string `json:"name"`
		Subtitle    string `json:"subtitle"`
		Summary     string `json:"summary"`
		ContentHTML string `json:"content_html"`
		Facts       []struct {
			Label string `json:"label"`
			Value string `json:"value"`
		} `json:"facts"`
	}
	found, _, err := s.get(ctx, "/persona", nil, &p)
	if err != nil || !found || p.Name == "" {
		return err
	}
	body := join(p.Subtitle, p.Summary, htmlToText(p.ContentHTML))
	for _, fact := range p.Facts {
		body = join(body, labeled(fact.Label, fact.Value))
	}
	out["persona:current"] = ready(Document{Type: "persona", TypeLabel: "人设档案", Title: p.Name, Summary: p.Summary, Body: body, URL: "/persona"})
	return nil
}

func (s *Service) collectFriendLinks(ctx context.Context, out map[string]entry) error {
	type link struct {
		Name        string `json:"name"`
		URL         string `json:"url"`
		Description string `json:"description"`
	}
	var b strings.Builder
	if err := each(ctx, s, "/friend-links", nil, 100, func(l link) {
		fmt.Fprintf(&b, "- %s（%s）%s\n", l.Name, l.URL, l.Description)
	}); err != nil {
		return err
	}
	if b.Len() > 0 {
		out["friend-links:all"] = ready(Document{Type: "page", TypeLabel: "页面", Title: "友情链接", Body: b.String(), URL: "/friends"})
	}
	return nil
}

func (s *Service) collectSite(ctx context.Context, out map[string]entry) error {
	settings, err := s.settings(ctx)
	if err != nil {
		return err
	}
	if body := join(settings.Bio, labeled("技术栈", settings.TechStack)); body != "" {
		out["site:about"] = ready(Document{Type: "page", TypeLabel: "页面", Title: "关于" + settings.Name, Body: body, URL: "/about"})
	}
	return nil
}

func metadata(key, value string) map[string]string {
	if value == "" {
		return map[string]string{}
	}
	return map[string]string{key: value}
}

func labeled(label, value string) string {
	if strings.TrimSpace(value) == "" {
		return ""
	}
	return label + "：" + strings.TrimSpace(value)
}

func join(parts ...string) string {
	kept := parts[:0:0]
	for _, part := range parts {
		if strings.TrimSpace(part) != "" {
			kept = append(kept, part)
		}
	}
	return strings.Join(kept, "\n\n")
}

package sticker

import (
	"archive/zip"
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/assistant"
)

const (
	// maxZipSize 限制压缩包大小，覆盖高清 PNG 分包，同时防止异常大包占满磁盘。
	maxZipSize     = 256 << 20
	maxZipDownload = 30 * time.Minute
	maxPackItems   = 500
)

// kitSource 是各种在线来源解析后的统一清单。
type kitSource struct {
	credit    *assistant.Source
	packs     []Pack
	items     []kitSourceItem
	etag      string
	unchanged bool
	archive   *zipArchive
}

// close 释放压缩包来源占用的临时文件，其他来源不做任何事。用完清单里的图片后才能调用。
func (k *kitSource) close() {
	if k.archive != nil {
		k.archive.close()
	}
}

// zipArchive 是打开着的临时压缩包，关闭时一并删除文件。
type zipArchive struct {
	*zip.ReadCloser
	path string
}

func (a *zipArchive) close() {
	_ = a.Close()
	_ = os.Remove(a.path)
}

type kitSourceItem struct {
	id          string
	pack        string
	hash        string
	url         string
	file        *zip.File // 压缩包里的图片，用到时才解压，避免整包图片同时占内存
	size        int64
	verifySHA1  bool
	unversioned bool // 清单没有写图片版本，hash 只由地址和说明算出
	description string
	emotions    []string
	status      string
	note        string
}

// unzip 解压压缩包里的一张图片。
func (i kitSourceItem) unzip() ([]byte, error) {
	rc, err := i.file.Open()
	if err != nil {
		return nil, fmt.Errorf("%w: %w", errSkip, err)
	}
	defer func() { _ = rc.Close() }()
	data, err := io.ReadAll(io.LimitReader(rc, maxKitImage+1))
	if err != nil {
		return nil, fmt.Errorf("%w: %w", errSkip, err)
	}
	if len(data) > maxKitImage {
		return nil, fmt.Errorf("%w: %s 超过 %d MB", errSkip, i.id, maxKitImage>>20)
	}
	return data, nil
}

func (s *Service) ghAPI() string {
	if s.githubAPI != "" {
		return strings.TrimRight(s.githubAPI, "/")
	}
	return "https://api.github.com"
}

func (s *Service) ghRaw() string {
	if s.githubRaw != "" {
		return strings.TrimRight(s.githubRaw, "/")
	}
	return "https://raw.githubusercontent.com"
}

// resolveKit 按套组地址识别来源并解析成统一清单，用完要调用 close。
// 支持 sticker-kit/1、在线清单 JSON（档案馆与 dsh-meme）、GitHub 仓库或子目录（含 AstrBot manifest.json）以及 .zip 压缩包。
func (s *Service) resolveKit(ctx context.Context, address string, state *kitState) (*kitSource, error) {
	u, err := url.Parse(address)
	if err != nil {
		return nil, err
	}
	if strings.HasSuffix(strings.ToLower(u.Path), ".zip") {
		return s.resolveRemoteZip(ctx, address, u, state.ETag)
	}
	if gh, ok := parseGitHubURL(u); ok {
		return s.resolveGitHub(ctx, address, gh)
	}
	raw, err := s.download(ctx, address, maxKitFile)
	if err != nil {
		return nil, err
	}
	return s.resolveJSONKit(ctx, address, u, raw)
}

func (s *Service) resolveJSONKit(ctx context.Context, address string, base *url.URL, raw []byte) (*kitSource, error) {
	var probe struct {
		Schema        string          `json:"schema"`
		SchemaVersion int             `json:"schema_version"`
		Kit           string          `json:"kit"`
		Categories    map[string]any  `json:"categories"`
		Memes         json.RawMessage `json:"memes"`
		Stickers      json.RawMessage `json:"stickers"`
	}
	if err := json.Unmarshal(raw, &probe); err != nil {
		return nil, fmt.Errorf("读取 %s: %w", address, err)
	}
	switch {
	case probe.Schema == kitSchema && kitName.MatchString(probe.Kit):
		return s.resolveStickerKitV1(ctx, address, base, raw)
	case probe.SchemaVersion > 0 && len(probe.Categories) > 0:
		return s.resolveAstrBotManifestJSON(ctx, address, base, raw)
	case len(probe.Memes) > 2 && probe.Memes[0] == '[':
		return resolveDSHManifest(address, base, raw)
	case len(probe.Stickers) > 2 && probe.Stickers[0] == '[':
		return resolveArchiveJSON(address, base, raw)
	default:
		return nil, fmt.Errorf("%w: 地址不是支持的表情套组", ErrInvalid)
	}
}

func (s *Service) resolveStickerKitV1(ctx context.Context, address string, base *url.URL, raw []byte) (*kitSource, error) {
	var meta kitMeta
	if err := json.Unmarshal(raw, &meta); err != nil {
		return nil, fmt.Errorf("读取 %s: %w", address, err)
	}
	origin := &url.URL{Scheme: base.Scheme, Host: base.Host}
	var manifest kitManifest
	if err := s.kitJSON(ctx, origin.JoinPath("api/kit", meta.Kit).String(), &manifest); err != nil {
		return nil, err
	}
	if len(manifest.Items) == 0 {
		return nil, errors.New("套组清单是空的")
	}
	credit := &assistant.Source{Title: clip(meta.Attribution.Author, 60), URL: origin.String()}
	for _, link := range meta.Attribution.Links {
		if u, err := url.Parse(link.URL); err == nil && u.Scheme == "https" {
			credit.URL = link.URL
			break
		}
	}
	titles := map[string]string{}
	for _, v := range meta.Packs {
		titles[v.Key] = strings.TrimSpace(v.Title)
	}
	known := map[string]int{}
	for i, v := range meta.Stickers {
		known[v.ID] = i
	}
	src := &kitSource{credit: credit}
	seenPack := map[string]bool{}
	for _, item := range manifest.Items {
		if !seenPack[item.Pack] {
			seenPack[item.Pack] = true
			src.packs = append(src.packs, Pack{ID: packID(address, item.Pack), Title: clip(cmp.Or(titles[item.Pack], item.Pack), 60)})
		}
		idx, ok := known[item.ID]
		if !ok {
			continue
		}
		about := meta.Stickers[idx]
		desc := about.Desc
		if about.Text != "" {
			desc += "，配字“" + about.Text + "”"
		}
		status, note := StatusApproved, ""
		// 两个角色的互动图单独发出容易误解，嘲讽对方的不适合直接发给访客。
		if about.Dir != "" || about.Emotion == "嘲讽" {
			status, note = StatusPending, "套组里的互动或嘲讽表情，确认合适后再使用"
		}
		picture := origin.JoinPath(manifest.GIFBase, url.PathEscape(item.Pack), url.PathEscape(item.File))
		picture.RawQuery = url.Values{"h": {item.Hash}}.Encode()
		src.items = append(src.items, kitSourceItem{
			id:          item.ID,
			pack:        item.Pack,
			hash:        item.Hash,
			url:         picture.String(),
			size:        item.Size,
			verifySHA1:  true,
			description: desc,
			emotions:    append([]string{about.Emotion}, about.Tags...),
			status:      status,
			note:        note,
		})
	}
	return src, nil
}

// resolveArchiveJSON 解析档案馆类 JSON（如 fisharchive.cc/stickers/index.json）。
func resolveArchiveJSON(address string, base *url.URL, raw []byte) (*kitSource, error) {
	var doc struct {
		Name        string `json:"name"`
		Site        string `json:"site"`
		Page        string `json:"page"`
		Attribution string `json:"attribution"`
		Stickers    []struct {
			ID       string   `json:"id"`
			Alt      string   `json:"alt"`
			Desc     string   `json:"description"`
			Tags     []string `json:"tags"`
			Original string   `json:"original"`
			Large    string   `json:"large"`
			Preview  string   `json:"preview"`
			URL      string   `json:"url"`
		} `json:"stickers"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, fmt.Errorf("读取 %s: %w", address, err)
	}
	title := clip(cmp.Or(doc.Name, base.Host), 60)
	creditURL := safeHTTPS(doc.Page, doc.Site, (&url.URL{Scheme: base.Scheme, Host: base.Host}).String())
	packKey := "default"
	src := &kitSource{
		credit: &assistant.Source{Title: title, URL: creditURL},
		packs:  []Pack{{ID: packID(address, packKey), Title: title}},
	}
	for _, st := range doc.Stickers {
		if len(src.items) >= maxPackItems {
			break
		}
		imgURL := resolveSafeImageURL(base, cmp.Or(st.Original, st.URL, st.Large, st.Preview))
		if imgURL == "" {
			continue
		}
		desc := strings.TrimSpace(cmp.Or(st.Alt, st.Desc))
		emotions := cleanEmotions(st.Tags)
		if len(emotions) == 0 {
			fallbackDesc, fallbackEmotions := inferMeta(imgURL, "", desc)
			if desc == "" {
				desc = fallbackDesc
			}
			emotions = fallbackEmotions
		}
		id := cmp.Or(st.ID, path.Base(imgURL))
		status := StatusApproved
		if len(emotions) == 0 {
			status = StatusPending
		}
		src.items = append(src.items, kitSourceItem{
			id:          id,
			pack:        packKey,
			hash:        shortHash(imgURL + "|" + desc),
			unversioned: true,
			url:         imgURL,
			description: desc,
			emotions:    emotions,
			status:      status,
		})
	}
	if len(src.items) == 0 {
		return nil, errors.New("套组清单是空的")
	}
	return src, nil
}

// resolveDSHManifest 解析 dsh-meme 清单 JSON（如 manifests/deepseek-chan.json）。
func resolveDSHManifest(address string, base *url.URL, raw []byte) (*kitSource, error) {
	var doc struct {
		ID       string `json:"id"`
		Name     string `json:"name"`
		Site     string `json:"site"`
		Homepage string `json:"homepage"`
		Author   string `json:"author"`
		Memes    []struct {
			URL         string `json:"url"`
			Tag         string `json:"tag"`
			Caption     string `json:"caption"`
			Keywords    string `json:"keywords"`
			File        string `json:"file"`
			Name        string `json:"name"`
			Description string `json:"description"`
		} `json:"memes"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, fmt.Errorf("读取 %s: %w", address, err)
	}
	packKey := cmp.Or(strings.TrimSpace(doc.ID), "default")
	title := clip(cmp.Or(doc.Name, packKey, base.Host), 60)
	creditURL := safeHTTPS(doc.Site, doc.Homepage, address)
	src := &kitSource{
		credit: &assistant.Source{Title: clip(cmp.Or(doc.Author, title), 60), URL: creditURL},
		packs:  []Pack{{ID: packID(address, packKey), Title: title}},
	}
	for i, m := range doc.Memes {
		if len(src.items) >= maxPackItems {
			break
		}
		imgURL := resolveSafeImageURL(base, m.URL)
		if imgURL == "" {
			continue
		}
		desc := strings.TrimSpace(cmp.Or(m.Description, m.Caption, m.Name))
		emotions := categoryEmotions(m.Tag)
		emotions = append(emotions, strings.Fields(m.Keywords)...)
		if m.Name != "" {
			emotions = append(emotions, m.Name)
		}
		emotions = cleanEmotions(emotions)
		if len(emotions) == 0 {
			_, emotions = inferMeta(cmp.Or(m.File, imgURL), m.Tag, desc)
		}
		id := cmp.Or(m.File, fmt.Sprintf("%d", i+1))
		status := StatusApproved
		if len(emotions) == 0 {
			status = StatusPending
		}
		src.items = append(src.items, kitSourceItem{
			id:          id,
			pack:        packKey,
			hash:        shortHash(imgURL + "|" + desc),
			unversioned: true,
			url:         imgURL,
			description: desc,
			emotions:    emotions,
			status:      status,
		})
	}
	if len(src.items) == 0 {
		return nil, errors.New("套组清单是空的")
	}
	return src, nil
}

type githubRef struct {
	owner   string
	repo    string
	ref     string
	subpath string
}

// parseGitHubURL 解析 github.com 仓库、子目录或 manifest.json 链接。
func parseGitHubURL(u *url.URL) (githubRef, bool) {
	host := strings.ToLower(u.Hostname())
	if host != "github.com" && host != "www.github.com" {
		return githubRef{}, false
	}
	parts := strings.Split(strings.Trim(u.Path, "/"), "/")
	if len(parts) < 2 || parts[0] == "" || parts[1] == "" {
		return githubRef{}, false
	}
	gh := githubRef{owner: parts[0], repo: strings.TrimSuffix(parts[1], ".git")}
	if len(parts) == 2 {
		return gh, true
	}
	switch parts[2] {
	case "tree":
		if len(parts) < 4 {
			return githubRef{}, false
		}
		gh.ref = parts[3]
		if len(parts) > 4 {
			gh.subpath = strings.Join(parts[4:], "/")
		}
		return gh, true
	case "blob":
		if len(parts) >= 5 && parts[len(parts)-1] == "manifest.json" {
			gh.ref = parts[3]
			if len(parts) > 5 {
				gh.subpath = strings.Join(parts[4:len(parts)-1], "/")
			}
			return gh, true
		}
	}
	return githubRef{}, false
}

type astrBotManifest struct {
	Name        string `json:"name"`
	Author      string `json:"author"`
	Homepage    string `json:"homepage"`
	Description string `json:"description"`
	Source      struct {
		Type    string `json:"type"`
		Repo    string `json:"repo"`
		Ref     string `json:"ref"`
		Subpath string `json:"subpath"`
	} `json:"source"`
	Categories map[string]struct {
		Description string `json:"description"`
	} `json:"categories"`
}

func (s *Service) resolveAstrBotManifestJSON(ctx context.Context, address string, base *url.URL, raw []byte) (*kitSource, error) {
	var m astrBotManifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil, fmt.Errorf("读取 %s: %w", address, err)
	}
	if m.Source.Type == "github" && strings.Count(m.Source.Repo, "/") == 1 {
		owner, repo, _ := strings.Cut(m.Source.Repo, "/")
		sub := strings.Trim(m.Source.Subpath, "./")
		return s.resolveGitHub(ctx, address, githubRef{owner: owner, repo: repo, ref: m.Source.Ref, subpath: sub})
	}
	if strings.EqualFold(base.Hostname(), "raw.githubusercontent.com") {
		parts := strings.Split(strings.Trim(base.Path, "/"), "/")
		if len(parts) >= 4 {
			sub := strings.Join(parts[3:len(parts)-1], "/")
			return s.resolveGitHub(ctx, address, githubRef{owner: parts[0], repo: parts[1], ref: parts[2], subpath: sub})
		}
	}
	return nil, fmt.Errorf("%w: 地址不是支持的表情套组", ErrInvalid)
}

func (s *Service) resolveGitHub(ctx context.Context, address string, gh githubRef) (*kitSource, error) {
	repoURL := fmt.Sprintf("https://github.com/%s/%s", gh.owner, gh.repo)
	if gh.ref == "" {
		var repoMeta struct {
			DefaultBranch string `json:"default_branch"`
		}
		if err := s.kitJSON(ctx, fmt.Sprintf("%s/repos/%s/%s", s.ghAPI(), url.PathEscape(gh.owner), url.PathEscape(gh.repo)), &repoMeta); err != nil {
			return nil, err
		}
		gh.ref = cmp.Or(repoMeta.DefaultBranch, "main")
	}
	var tree struct {
		Tree []struct {
			Path string `json:"path"`
			Type string `json:"type"`
			SHA  string `json:"sha"`
			Size int64  `json:"size"`
		} `json:"tree"`
	}
	treeURL := fmt.Sprintf("%s/repos/%s/%s/git/trees/%s?recursive=1",
		s.ghAPI(), url.PathEscape(gh.owner), url.PathEscape(gh.repo), url.PathEscape(gh.ref))
	if err := s.kitJSON(ctx, treeURL, &tree); err != nil {
		return nil, err
	}
	prefix := strings.Trim(gh.subpath, "/")
	if prefix != "" {
		prefix += "/"
	}
	manifestPath := prefix + "manifest.json"
	hasManifest := false
	type blob struct {
		rel  string
		full string
		sha  string
		size int64
	}
	var blobs []blob
	for _, entry := range tree.Tree {
		if entry.Type != "blob" {
			continue
		}
		if entry.Path == manifestPath {
			hasManifest = true
			continue
		}
		if prefix != "" && !strings.HasPrefix(entry.Path, prefix) {
			continue
		}
		rel := strings.TrimPrefix(entry.Path, prefix)
		if !isImagePath(rel) {
			continue
		}
		blobs = append(blobs, blob{rel: rel, full: entry.Path, sha: entry.SHA, size: entry.Size})
	}

	var manifest *astrBotManifest
	if hasManifest {
		if raw, err := s.download(ctx, s.rawGitHubURL(gh, manifestPath), maxKitFile); err == nil {
			var parsed astrBotManifest
			if json.Unmarshal(raw, &parsed) == nil && (parsed.Name != "" || len(parsed.Categories) > 0) {
				manifest = &parsed
			}
		}
	}

	title := gh.repo
	if gh.subpath != "" {
		title = gh.repo + "/" + path.Base(gh.subpath)
	}
	author := gh.owner
	creditURL := repoURL
	if manifest != nil {
		title = cmp.Or(strings.TrimSpace(manifest.Name), title)
		author = cmp.Or(strings.TrimSpace(manifest.Author), author)
		creditURL = safeHTTPS(manifest.Homepage, repoURL)
	}
	title = clip(title, 60)

	// 若存在 AstrBot manifest 且有 memes/ 目录，只收 memes/ 下图片，避免混入预览总览图。
	useMemesOnly := manifest != nil && slices.ContainsFunc(blobs, func(b blob) bool {
		return strings.HasPrefix(b.rel, "memes/")
	})
	if !useMemesOnly && gh.subpath == "" {
		// 仓库根目录未指定子目录时，优先收敛到常见表情目录，避开 previews/docs/assets。
		for _, dir := range []string{"memes/", "stickers/", "emoji/", "gifs/"} {
			if slices.ContainsFunc(blobs, func(b blob) bool { return strings.HasPrefix(b.rel, dir) }) {
				filtered := make([]blob, 0, len(blobs))
				for _, b := range blobs {
					if strings.HasPrefix(b.rel, dir) {
						filtered = append(filtered, b)
					}
				}
				blobs = filtered
				break
			}
		}
	}

	// 同目录存在同名动图时跳过 *_still.png 静态副本（如 ClawdMoji）。
	hasGIFInDir := map[string]bool{}
	for _, b := range blobs {
		if strings.HasSuffix(strings.ToLower(b.rel), ".gif") {
			hasGIFInDir[path.Dir(b.rel)] = true
		}
	}

	packKey := cmp.Or(strings.Trim(gh.subpath, "/"), "default")
	src := &kitSource{
		credit: &assistant.Source{Title: clip(cmp.Or(title, author), 60), URL: creditURL},
		packs:  []Pack{{ID: packID(address, packKey), Title: title}},
	}
	for _, b := range blobs {
		if len(src.items) >= maxPackItems {
			break
		}
		if useMemesOnly && !strings.HasPrefix(b.rel, "memes/") {
			continue
		}
		if shouldSkipImage(b.rel, hasGIFInDir) {
			continue
		}
		cat, catDesc := extractCategory(b.rel, manifest)
		desc, emotions := inferMeta(b.rel, cat, catDesc)
		status := StatusApproved
		if len(emotions) == 0 {
			status = StatusPending
		}
		src.items = append(src.items, kitSourceItem{
			id:          b.rel,
			pack:        packKey,
			hash:        b.sha,
			url:         s.rawGitHubURL(gh, b.full),
			size:        b.size,
			description: desc,
			emotions:    emotions,
			status:      status,
		})
	}
	if len(src.items) == 0 {
		return nil, errors.New("套组清单是空的")
	}
	return src, nil
}

func (s *Service) rawGitHubURL(gh githubRef, filePath string) string {
	segs := strings.Split(filePath, "/")
	for i, seg := range segs {
		segs[i] = url.PathEscape(seg)
	}
	return fmt.Sprintf("%s/%s/%s/%s/%s",
		s.ghRaw(), url.PathEscape(gh.owner), url.PathEscape(gh.repo), url.PathEscape(gh.ref), strings.Join(segs, "/"))
}

// resolveRemoteZip 流式下载在线 .zip 压缩包并解析为 kitSource。支持 ETag 304 避免重复下载大包。
func (s *Service) resolveRemoteZip(ctx context.Context, address string, u *url.URL, etag string) (*kitSource, error) {
	// 这个客户端没有总超时，对方不再发送数据时不能一直占着同步。
	ctx, cancel := context.WithTimeout(ctx, maxZipDownload)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "MofuBot")
	if etag != "" {
		req.Header.Set("If-None-Match", etag)
	}
	resp, err := s.bulkClient().Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode == http.StatusNotModified {
		return &kitSource{unchanged: true, etag: etag}, nil
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s 返回 %s", address, resp.Status)
	}
	fallback := strings.TrimSuffix(path.Base(u.Path), path.Ext(u.Path))
	src, err := parseZipArchive(resp.Body, address, fallback, address)
	if err != nil {
		return nil, err
	}
	src.etag = resp.Header.Get("ETag")
	return src, nil
}

// openZip 把压缩包存成临时文件再打开，由调用方关闭。
func openZip(r io.Reader) (*zipArchive, error) {
	tmp, err := os.CreateTemp("", "mofubot-*.zip")
	if err != nil {
		return nil, err
	}
	written, err := io.Copy(tmp, io.LimitReader(r, maxZipSize+1))
	err = cmp.Or(err, tmp.Close())
	if err == nil && written > maxZipSize {
		err = fmt.Errorf("%w: 压缩包超过 %d MB", ErrInvalid, maxZipSize>>20)
	}
	var zr *zip.ReadCloser
	if err == nil {
		if zr, err = zip.OpenReader(tmp.Name()); err != nil {
			err = fmt.Errorf("%w: 无法打开压缩包", ErrInvalid)
		}
	}
	if err != nil {
		_ = os.Remove(tmp.Name())
		return nil, err
	}
	return &zipArchive{ReadCloser: zr, path: tmp.Name()}, nil
}

// parseZipArchive 从压缩包解析出统一清单（供在线 ZIP 和本地上传 ZIP 共用），用完要调用 close。
func parseZipArchive(r io.Reader, packPrefix, fallbackName, creditURL string) (_ *kitSource, err error) {
	zr, err := openZip(r)
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			zr.close()
		}
	}()

	var manifest *astrBotManifest
	var files []*zip.File
	hasGIFInDir := map[string]bool{}
	for _, f := range zr.File {
		if f.FileInfo().IsDir() {
			continue
		}
		clean := path.Clean(strings.ReplaceAll(f.Name, "\\", "/"))
		if strings.HasPrefix(clean, "../") || clean == ".." || strings.HasPrefix(clean, "/") {
			continue
		}
		if path.Base(clean) == "manifest.json" && manifest == nil && f.UncompressedSize64 <= maxKitFile {
			if rc, err := f.Open(); err == nil {
				if raw, err := io.ReadAll(io.LimitReader(rc, maxKitFile)); err == nil {
					var parsed astrBotManifest
					if json.Unmarshal(raw, &parsed) == nil && (parsed.Name != "" || len(parsed.Categories) > 0) {
						manifest = &parsed
					}
				}
				_ = rc.Close()
			}
			continue
		}
		if !isImagePath(clean) {
			continue
		}
		if strings.HasSuffix(strings.ToLower(clean), ".gif") {
			hasGIFInDir[path.Dir(clean)] = true
		}
		files = append(files, f)
	}

	title := clip(cmp.Or(fallbackName, "表情包"), 60)
	author := ""
	if manifest != nil {
		title = clip(cmp.Or(strings.TrimSpace(manifest.Name), title), 60)
		author = strings.TrimSpace(manifest.Author)
		if u := safeHTTPS(manifest.Homepage, ""); u != "" {
			creditURL = u
		}
	}
	packKey := "default"
	src := &kitSource{
		packs:   []Pack{{ID: packID(packPrefix, packKey), Title: title}},
		archive: zr,
	}
	if creditURL != "" {
		src.credit = &assistant.Source{Title: clip(cmp.Or(author, title), 60), URL: creditURL}
	}

	useMemesOnly := manifest != nil && slices.ContainsFunc(files, func(f *zip.File) bool {
		clean := path.Clean(strings.ReplaceAll(f.Name, "\\", "/"))
		return strings.HasPrefix(clean, "memes/") || strings.Contains(clean, "/memes/")
	})

	for _, f := range files {
		if len(src.items) >= maxPackItems {
			break
		}
		clean := path.Clean(strings.ReplaceAll(f.Name, "\\", "/"))
		if useMemesOnly && !strings.HasPrefix(clean, "memes/") && !strings.Contains(clean, "/memes/") {
			continue
		}
		if shouldSkipImage(clean, hasGIFInDir) {
			continue
		}
		if f.UncompressedSize64 > maxKitImage {
			slog.Warn("跳过压缩包中过大的表情", "file", clean, "bytes", f.UncompressedSize64)
			continue
		}
		cat, catDesc := extractCategory(clean, manifest)
		desc, emotions := inferMeta(clean, cat, catDesc)
		status := StatusApproved
		if len(emotions) == 0 {
			status = StatusPending
		}
		src.items = append(src.items, kitSourceItem{
			id:          clean,
			pack:        packKey,
			hash:        fmt.Sprintf("%08x-%x", f.CRC32, f.UncompressedSize64),
			file:        f,
			description: desc,
			emotions:    emotions,
			status:      status,
		})
	}
	if len(src.items) == 0 {
		return nil, errors.New("压缩包里没有可用的表情图片")
	}
	return src, nil
}

func isImagePath(p string) bool {
	ext := strings.ToLower(path.Ext(p))
	return slices.Contains([]string{".png", ".jpg", ".jpeg", ".gif", ".webp"}, ext)
}

var skipDirs = []string{"__macosx", "previews", "preview", "docs", "source", "tools", "_template", ".github"}

func shouldSkipImage(rel string, hasGIFInDir map[string]bool) bool {
	parts := strings.Split(rel, "/")
	for _, seg := range parts[:len(parts)-1] {
		low := strings.ToLower(seg)
		if strings.HasPrefix(low, ".") || slices.Contains(skipDirs, low) {
			return true
		}
	}
	base := path.Base(rel)
	low := strings.ToLower(base)
	if strings.HasPrefix(low, ".") {
		return true
	}
	stem := strings.TrimSuffix(low, path.Ext(low))
	for _, banned := range []string{"cover", "overview", "preview", "banner", "social-preview", "og-card"} {
		if stem == banned || strings.HasPrefix(stem, banned+"_") || strings.HasPrefix(stem, banned+"-") {
			return true
		}
	}
	if strings.HasSuffix(stem, "_still") && hasGIFInDir[path.Dir(rel)] {
		return true
	}
	return false
}

func extractCategory(rel string, manifest *astrBotManifest) (cat, catDesc string) {
	parts := strings.Split(rel, "/")
	if len(parts) >= 2 {
		// 优先取 memes/<cat>/<file> 中的 <cat>，否则取直接父目录名。
		for i := 0; i < len(parts)-2; i++ {
			if strings.EqualFold(parts[i], "memes") {
				cat = parts[i+1]
				break
			}
		}
		if cat == "" {
			parent := parts[len(parts)-2]
			if !slices.Contains([]string{"stickers", "memes", "emoji", "gifs", "chibi", "chibi-reply-480"}, strings.ToLower(parent)) {
				cat = parent
			}
		}
	}
	if manifest != nil && cat != "" {
		if c, ok := manifest.Categories[cat]; ok {
			catDesc = strings.TrimSpace(c.Description)
		}
	}
	return cat, catDesc
}

var (
	leadDigits  = regexp.MustCompile(`^[\d]+[\s_-]+`)
	trailDigits = regexp.MustCompile(`[\s_-]*\d+$`)
	prefixNoise = regexp.MustCompile(`^(?i)(?:chibi|clawd|sticker|emote|emoji|meme)[_-]+`)
)

// inferMeta 从文件路径与目录分类中提取中文情绪词和画面说明。
func inferMeta(rel, category, catDesc string) (desc string, emotions []string) {
	emotions = append(emotions, categoryEmotions(category)...)

	base := path.Base(rel)
	stem := strings.TrimSuffix(base, path.Ext(base))
	stem = leadDigits.ReplaceAllString(stem, "")
	stem = prefixNoise.ReplaceAllString(stem, "")
	stem = strings.TrimSpace(trailDigits.ReplaceAllString(stem, ""))

	// 中文文件名直接作为场景词与说明，英文文件名则拆词映射常见情绪。
	if hasHan(stem) {
		clean := strings.TrimSpace(strings.NewReplacer("_", " ", "-", " ").Replace(stem))
		if clean != "" {
			desc = clean
			if utf8.RuneCountInString(clean) <= 12 {
				emotions = append(emotions, clean)
			}
			for _, part := range strings.Fields(clean) {
				if hasHan(part) && utf8.RuneCountInString(part) <= 8 {
					emotions = append(emotions, part)
				}
			}
			emotions = append(emotions, chineseHintEmotions(clean)...)
		}
	} else if stem != "" {
		words := splitTokens(stem)
		var mapped []string
		for _, w := range words {
			if ems := categoryEmotions(w); len(ems) > 0 {
				emotions = append(emotions, ems...)
				mapped = append(mapped, ems[0])
			}
		}
		if len(mapped) > 0 {
			desc = strings.Join(dedup(mapped), "、")
		} else {
			desc = strings.Join(words, " ")
		}
	}

	emotions = cleanEmotions(emotions)
	if desc == "" {
		switch {
		case len(emotions) > 0:
			desc = strings.Join(emotions[:min(len(emotions), 3)], "、")
		case catDesc != "":
			desc = clip(catDesc, 60)
		default:
			desc = clip(stem, 60)
		}
	}
	return clip(desc, 200), emotions
}

func hasHan(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
}

func splitTokens(s string) []string {
	return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r)
	})
}

func dedup(in []string) []string {
	out := make([]string, 0, len(in))
	for _, v := range in {
		if !slices.Contains(out, v) {
			out = append(out, v)
		}
	}
	return out
}

func shortHash(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:8])
}

func safeHTTPS(candidates ...string) string {
	for _, raw := range candidates {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			continue
		}
		if u, err := url.Parse(raw); err == nil && u.Scheme == "https" && u.Host != "" {
			return raw
		}
	}
	return ""
}

func resolveSafeImageURL(base *url.URL, raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	if !u.IsAbs() {
		u = base.ResolveReference(u)
	}
	if u.Scheme != "https" || u.Host == "" || u.User != nil {
		return ""
	}
	return u.String()
}

// categoryEmotions 将社区表情包常见的英文分类与文件名词根映射为中文情绪词。
var emotionMap = map[string][]string{
	"happy":         {"开心", "愉快", "庆祝"},
	"smile":         {"微笑", "开心"},
	"laugh":         {"大笑", "搞笑"},
	"yay":           {"开心", "欢呼"},
	"cheer":         {"加油", "欢呼"},
	"clap":          {"鼓掌", "赞"},
	"celebrate":     {"庆祝", "开心"},
	"birthday":      {"生日", "庆祝"},
	"like":          {"赞同", "点赞", "喜欢"},
	"love":          {"喜欢", "比心", "爱你"},
	"heart":         {"比心", "喜欢"},
	"hearts":        {"比心", "开心"},
	"affection":     {"喜欢", "贴贴", "比心"},
	"hug":           {"抱抱", "安慰"},
	"comfort":       {"安慰", "摸头"},
	"angry":         {"生气", "吐槽"},
	"mad":           {"生气", "炸毛"},
	"pout":          {"气鼓鼓", "委屈"},
	"hiss":          {"炸毛", "生气"},
	"fire":          {"着火", "崩溃", "淡定"},
	"sad":           {"难过", "委屈"},
	"cry":           {"哭泣", "委屈"},
	"crying":        {"哭泣", "委屈"},
	"sigh":          {"叹气", "无奈"},
	"shy":           {"害羞", "脸红"},
	"blush":         {"脸红", "害羞"},
	"confused":      {"疑惑", "思考"},
	"puzzled":       {"疑惑", "问号"},
	"question":      {"疑问", "疑惑"},
	"think":         {"思考", "疑惑"},
	"thinking":      {"思考", "疑惑"},
	"detective":     {"思考", "调查"},
	"surprised":     {"惊讶", "震惊"},
	"stunned":       {"震惊", "呆住"},
	"shock":         {"震惊", "惊讶"},
	"shocked":       {"震惊", "惊讶"},
	"blank":         {"发呆", "宕机"},
	"smug":          {"得意", "傲娇"},
	"proud":         {"得意", "骄傲"},
	"fool":          {"得意", "搞笑", "调皮"},
	"clown":         {"小丑", "搞笑"},
	"mischief":      {"调皮", "吐舌"},
	"wink":          {"眨眼", "卖萌"},
	"meow":          {"卖萌", "猫猫"},
	"cat":           {"卖萌", "猫猫"},
	"color":         {"花痴", "心动"},
	"sleep":         {"睡觉", "困", "晚安"},
	"sleepy":        {"困", "睡觉"},
	"night":         {"晚安", "睡觉"},
	"blanket":       {"躺平", "睡觉"},
	"morning":       {"早安", "打招呼"},
	"greeting":      {"打招呼", "你好"},
	"wave":          {"挥手", "打招呼"},
	"arriving":      {"来了", "打招呼"},
	"bye":           {"再见", "拜拜"},
	"food":          {"吃饭", "干饭"},
	"eat":           {"吃饭", "干饭"},
	"cake":          {"吃瓜", "蛋糕", "开心"},
	"boba":          {"奶茶", "喝饮料"},
	"tea":           {"喝茶", "吃瓜"},
	"coffee":        {"喝咖啡", "工作"},
	"watermelon":    {"吃瓜", "开心"},
	"money":         {"发财", "红包"},
	"entertainment": {"玩耍", "摸鱼"},
	"daily":         {"日常", "摸鱼"},
	"work":          {"工作", "加班"},
	"bug":           {"修bug", "吐槽"},
	"bugcatcher":    {"抓bug", "工作"},
	"thanks":        {"感谢", "谢谢"},
	"bow":           {"感谢", "鞠躬"},
	"sorry":         {"抱歉", "委屈"},
	"help":          {"救命", "求助"},
	"peek":          {"暗中观察", "偷看"},
	"binoculars":    {"暗中观察", "围观"},
	"okay":          {"好的", "收到"},
	"ok":            {"好的", "收到"},
	"received":      {"收到", "好的"},
	"thumbs":        {"点赞", "赞同"},
	"dealwithit":    {"酷", "得意"},
	"cool":          {"酷", "得意"},
	"mallet":        {"敲打", "吐槽"},
	"bubble":        {"发呆", "摸鱼"},
	"balloon":       {"开心", "庆祝"},
	"autumn":        {"发呆", "日常"},
	"barbie":        {"卖萌", "酷"},
	"cakeaboo":      {"惊喜", "卖萌"},
	"clawd9000":     {"神秘", "思考"},
	"corkhat":       {"酷", "调皮"},
	"downunder":     {"搞笑", "发呆"},
}

func categoryEmotions(key string) []string {
	low := strings.ToLower(strings.TrimSpace(key))
	if low == "" {
		return nil
	}
	if ems, ok := emotionMap[low]; ok {
		return append([]string{}, ems...)
	}
	return nil
}

// chineseHintEmotions 为常见中文场景词补充通用情绪标签，提升按情绪挑图命中率。
func chineseHintEmotions(text string) []string {
	hints := []struct {
		match []string
		add   []string
	}{
		{[]string{"开心", "好耶", "下班", "收工", "搞定", "庆祝", "赞"}, []string{"开心"}},
		{[]string{"生气", "炸毛", "气鼓鼓", "撬棍", "敲打", "无语"}, []string{"生气"}},
		{[]string{"难过", "哭", "委屈", "抱歉", "对不起", "呜"}, []string{"难过", "委屈"}},
		{[]string{"害羞", "脸红", "贴贴", "比心", "抱抱"}, []string{"害羞", "喜欢"}},
		{[]string{"收到", "好的", "可以", "没问题", "赞同"}, []string{"收到", "赞同"}},
		{[]string{"思考", "想想", "疑惑", "问号", "宕机", "发呆"}, []string{"疑惑", "思考"}},
		{[]string{"早安", "你好", "在吗", "来了"}, []string{"打招呼"}},
		{[]string{"晚安", "睡", "困", "躺平", "摸鱼"}, []string{"睡觉", "困"}},
		{[]string{"吃", "喝", "干饭", "开饭", "奶茶", "咖啡"}, []string{"吃饭"}},
		{[]string{"谢谢", "感谢", "辛苦"}, []string{"感谢"}},
		{[]string{"观察", "偷看", "吃瓜", "围观"}, []string{"吃瓜", "暗中观察"}},
	}
	var out []string
	for _, h := range hints {
		for _, m := range h.match {
			if strings.Contains(text, m) {
				out = append(out, h.add...)
				break
			}
		}
	}
	return out
}

package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appcomment "violet-api/internal/application/comment"
	apppost "violet-api/internal/application/post"
	domainapitoken "violet-api/internal/domain/api_token"
	domaincomment "violet-api/internal/domain/comment"
	"violet-api/internal/middleware"
)

// textOf 提取 CallToolResult 首条内容的文本（okResult/errResult 都是 TextContent）。
func textOf(t *testing.T, res *mcp.CallToolResult) string {
	t.Helper()
	tc, ok := res.Content[0].(*mcp.TextContent)
	require.True(t, ok, "首条 Content 应为 *TextContent")
	return tc.Text
}

// fakeCommentSearchService 内存版评论检索服务，记录被调参数。seam #2：不依赖 DB。
type fakeCommentSearchService struct {
	searchRes *appcomment.SearchCommentsResult
	statsRes  *appcomment.CommentStatsResult
	err       error

	gotQuery        string
	gotAnchorFilter domaincomment.AnchorFilter
	gotLimit        int
	gotOffset       int
}

func (f *fakeCommentSearchService) SearchComments(_ context.Context, query string, af domaincomment.AnchorFilter, limit, offset int) (*appcomment.SearchCommentsResult, error) {
	f.gotQuery, f.gotAnchorFilter, f.gotLimit, f.gotOffset = query, af, limit, offset
	return f.searchRes, f.err
}

func (f *fakeCommentSearchService) ListRecentComments(_ context.Context, af domaincomment.AnchorFilter, limit, offset int) (*appcomment.SearchCommentsResult, error) {
	f.gotAnchorFilter, f.gotLimit, f.gotOffset = af, limit, offset
	return f.searchRes, f.err
}

func (f *fakeCommentSearchService) CommentStats(_ context.Context) (*appcomment.CommentStatsResult, error) {
	return f.statsRes, f.err
}

func oneCommentResult() *appcomment.SearchCommentsResult {
	return &appcomment.SearchCommentsResult{
		Comments: []appcomment.AdminCommentDTO{{PostTitle: "T", CommentDTO: appcomment.CommentDTO{Body: "反馈"}}},
	}
}

// ---- search_comments ----

func TestSearchComments_DelegatesWithReadScope(t *testing.T) {
	svc := &fakeCommentSearchService{searchRes: oneCommentResult()}
	tools := NewCommentTools(svc, nil, nil)

	res, _, err := tools.SearchComments(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()), searchCommentsArgs{Query: "公式"})
	require.NoError(t, err)
	require.False(t, res.IsError)
	assert.Equal(t, "公式", svc.gotQuery)
	assert.Equal(t, domaincomment.AnchorFilterAll, svc.gotAnchorFilter, "空 type 默认 all")
	assert.Equal(t, 20, svc.gotLimit, "limit 缺省 20")
}

func TestSearchComments_RejectedWithoutScope(t *testing.T) {
	tools := NewCommentTools(&fakeCommentSearchService{}, nil, nil)

	res, _, _ := tools.SearchComments(context.Background(),
		reqWithToken(nil, uuidUser()), searchCommentsArgs{Query: "x"})
	assert.True(t, res.IsError, "无 comments:read scope 应拒绝")
}

func TestSearchComments_EmptyQueryIsToolError(t *testing.T) {
	tools := NewCommentTools(&fakeCommentSearchService{}, nil, nil)

	res, _, _ := tools.SearchComments(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()), searchCommentsArgs{})
	assert.True(t, res.IsError, "空 query 应为 tool error")
}

func TestSearchComments_InvalidType(t *testing.T) {
	tools := NewCommentTools(&fakeCommentSearchService{}, nil, nil)

	res, _, _ := tools.SearchComments(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()),
		searchCommentsArgs{Query: "x", Type: "bogus"})
	assert.True(t, res.IsError)
}

func TestSearchComments_AnnotationFilter(t *testing.T) {
	svc := &fakeCommentSearchService{searchRes: oneCommentResult()}
	tools := NewCommentTools(svc, nil, nil)

	_, _, _ = tools.SearchComments(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()),
		searchCommentsArgs{Query: "x", Type: "annotation"})
	assert.Equal(t, domaincomment.AnchorFilterAnnotation, svc.gotAnchorFilter)
}

func TestSearchComments_LimitClampedTo50(t *testing.T) {
	svc := &fakeCommentSearchService{searchRes: oneCommentResult()}
	tools := NewCommentTools(svc, nil, nil)

	_, _, _ = tools.SearchComments(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()),
		searchCommentsArgs{Query: "x", Limit: 999})
	assert.Equal(t, 50, svc.gotLimit, "limit 超出钳制到 50")
}

func TestSearchComments_EmptyResultHint(t *testing.T) {
	tools := NewCommentTools(&fakeCommentSearchService{searchRes: &appcomment.SearchCommentsResult{}}, nil, nil)

	res, _, err := tools.SearchComments(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()),
		searchCommentsArgs{Query: "不存在"})
	require.NoError(t, err)
	// 首页空结果给可操作提示（错误即指令）
	assert.Contains(t, textOf(t, res), "建议")
}

// ---- list_recent_comments ----

func TestListRecentComments_DelegatesWithScope(t *testing.T) {
	svc := &fakeCommentSearchService{searchRes: oneCommentResult()}
	tools := NewCommentTools(svc, nil, nil)

	res, _, err := tools.ListRecentComments(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()), listRecentCommentsArgs{})
	require.NoError(t, err)
	require.False(t, res.IsError)
	// list 不传 query，只传 anchorFilter
	assert.Equal(t, domaincomment.AnchorFilterAll, svc.gotAnchorFilter)
}

func TestListRecentComments_RejectedWithoutScope(t *testing.T) {
	tools := NewCommentTools(&fakeCommentSearchService{}, nil, nil)

	res, _, _ := tools.ListRecentComments(context.Background(),
		reqWithToken(nil, uuidUser()), listRecentCommentsArgs{})
	assert.True(t, res.IsError)
}

func TestListRecentComments_EmptyResultHint(t *testing.T) {
	tools := NewCommentTools(&fakeCommentSearchService{searchRes: &appcomment.SearchCommentsResult{}}, nil, nil)

	res, _, err := tools.ListRecentComments(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()), listRecentCommentsArgs{})
	require.NoError(t, err)
	// 空结果给通用提示（非 query 提示）
	assert.Contains(t, textOf(t, res), "暂无")
}

// ---- comment_stats ----

func TestCommentStats_DelegatesWithScope(t *testing.T) {
	svc := &fakeCommentSearchService{statsRes: &appcomment.CommentStatsResult{}}
	svc.statsRes.Summary.TotalAnnotations = 5
	tools := NewCommentTools(svc, nil, nil)

	res, _, err := tools.CommentStats(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()), struct{}{})
	require.NoError(t, err)
	require.False(t, res.IsError)
}

func TestCommentStats_RejectedWithoutScope(t *testing.T) {
	tools := NewCommentTools(&fakeCommentSearchService{}, nil, nil)

	res, _, _ := tools.CommentStats(context.Background(),
		reqWithToken(nil, uuidUser()), struct{}{})
	assert.True(t, res.IsError)
}

func TestCommentStats_EmptyResultHint(t *testing.T) {
	tools := NewCommentTools(&fakeCommentSearchService{statsRes: &appcomment.CommentStatsResult{}}, nil, nil)

	res, _, err := tools.CommentStats(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()), struct{}{})
	require.NoError(t, err)
	assert.Contains(t, textOf(t, res), "暂无")
}

// ---- create_comment / create_annotation / create_block_comment ----

func intPtr(v int) *int { return &v }

type fakeCommentWriteService struct {
	got    appcomment.CreateInput
	gotCtx context.Context
	dto    appcomment.CommentDTO
	err    error
	calls  int
}

func (f *fakeCommentWriteService) Create(ctx context.Context, in appcomment.CreateInput) (appcomment.CommentDTO, error) {
	f.calls++
	f.got = in
	f.gotCtx = ctx
	return f.dto, f.err
}

type fakeCommentPostLookup struct {
	bySlug map[string]apppost.PostDTO
	byID   map[string]apppost.PostDTO // 仅已发布文章
	err    error
}

func (f *fakeCommentPostLookup) GetPublishedByID(_ context.Context, id string) (apppost.PostDTO, error) {
	if f.err != nil {
		return apppost.PostDTO{}, f.err
	}
	dto, ok := f.byID[id]
	if !ok {
		return apppost.PostDTO{}, fmt.Errorf("not found")
	}
	return dto, nil
}

// publishedP1 默认把 p1 视为已发布文章（含正文供 block_text 校验）。
func publishedP1() *fakeCommentPostLookup {
	return &fakeCommentPostLookup{byID: map[string]apppost.PostDTO{
		"p1": {
			ID:          "p1",
			ContentMD:   "hello world\n\n整段段落文本",
			ContentHTML: "<p>hello world</p><p>整段段落文本</p>",
		},
	}}
}

func (f *fakeCommentPostLookup) GetPublishedBySlug(_ context.Context, slug string) (apppost.PostDTO, error) {
	if f.err != nil {
		return apppost.PostDTO{}, f.err
	}
	dto, ok := f.bySlug[slug]
	if !ok {
		return apppost.PostDTO{}, fmt.Errorf("not found")
	}
	return dto, nil
}

func TestCreateComment_RequiresWriteScope(t *testing.T) {
	tools := NewCommentTools(nil, &fakeCommentWriteService{}, nil)
	res, _, _ := tools.CreateComment(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()),
		createCommentArgs{PostID: "p1", Body: "hi"})
	assert.True(t, res.IsError, "仅 comments:read 应拒绝写入")
}

func TestCreateComment_AsAIIdentity(t *testing.T) {
	w := &fakeCommentWriteService{}
	tools := NewCommentTools(nil, w, publishedP1())
	uid := uuidUser()
	res, _, err := tools.CreateComment(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uid),
		createCommentArgs{PostID: "p1", Body: "  hi  "})
	require.NoError(t, err)
	require.False(t, res.IsError)
	assert.Equal(t, 1, w.calls)
	assert.True(t, w.got.IsAI)
	assert.Equal(t, uid, w.got.UserID)
	assert.Equal(t, "hi", w.got.Body)
	assert.Nil(t, w.got.Anchor)
	assert.True(t, w.got.RejectAnchoredParent, "create_comment 不得继承批注锚点")
	assert.False(t, w.got.RequireParentAnchor)
	op, _ := w.gotCtx.Value(middleware.UserIDKey).(string)
	assert.Equal(t, uid, op, "Create ctx 须带 PAT 持有人 UserIDKey（审计 actor）")
}

func TestCreateComment_ResolvesSlug(t *testing.T) {
	w := &fakeCommentWriteService{dto: appcomment.CommentDTO{ID: "c1"}}
	posts := &fakeCommentPostLookup{bySlug: map[string]apppost.PostDTO{
		"react-tweet": {ID: "post-uuid-1", Slug: "react-tweet"},
	}}
	tools := NewCommentTools(nil, w, posts)
	res, _, err := tools.CreateComment(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createCommentArgs{Slug: "react-tweet", Body: "nice"})
	require.NoError(t, err)
	require.False(t, res.IsError)
	assert.Equal(t, "post-uuid-1", w.got.PostID)
}
func TestCreateAnnotation_BuildsAnchor(t *testing.T) {
	w := &fakeCommentWriteService{dto: appcomment.CommentDTO{ID: "c1", IsAI: true}}
	tools := NewCommentTools(nil, w, publishedP1())
	res, _, err := tools.CreateAnnotation(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createAnnotationArgs{
			PostID: "p1", Body: "批注", SelectedText: "hello",
			StartOffset: intPtr(0), EndOffset: intPtr(5), BlockText: "hello world",
		})
	require.NoError(t, err)
	require.False(t, res.IsError)
	require.NotNil(t, w.got.Anchor)
	assert.Equal(t, "hello", w.got.Anchor.SelectedText)
	assert.True(t, w.got.IsAI)
}

func TestCreateAnnotation_AcceptsHeadingAnchor(t *testing.T) {
	w := &fakeCommentWriteService{dto: appcomment.CommentDTO{ID: "c1", IsAI: true}}
	posts := &fakeCommentPostLookup{byID: map[string]apppost.PostDTO{
		"h1": {ID: "h1", ContentHTML: "<h1>唯一标题</h1>"},
	}}
	tools := NewCommentTools(nil, w, posts)
	res, _, err := tools.CreateAnnotation(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createAnnotationArgs{
			PostID: "h1", Body: "批注", SelectedText: "唯一标题",
			StartOffset: intPtr(0), EndOffset: intPtr(4), BlockText: "唯一标题",
		})
	require.NoError(t, err)
	require.False(t, res.IsError)
	require.NotNil(t, w.got.Anchor)
}

func TestCreateAnnotation_RejectsUnannotatableNodes(t *testing.T) {
	for _, tc := range []struct {
		name  string
		html  string
		block string
	}{
		{"table", "<table><tr><th>表头</th><td>单元格</td></tr></table>", "单元格"},
		{"imageOnly", `<p><img alt="图片"></p>`, "图片"},
		{"figure", "<figure><figcaption>图注</figcaption></figure>", "图注"},
		{"blockMath", `<div data-type="block-math" data-latex="x^2"></div>`, "x^2"},
		{"diagram", `<div data-type="diagram-block" data-source="flow"></div>`, "flow"},
		{"code", "<pre><code>hello</code></pre>", "hello"},
		{"runnable", `<pre data-runnable="true" data-source="print(1)"><code>print(1)</code></pre>`, "print(1)"},
		{"embed", `<pre><code class="language-dialogue">{"text":"hi"}</code></pre>`, `{"text":"hi"}`},
		{"summary", "<details><summary>摘要</summary><p>正文</p></details>", "摘要"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := &fakeCommentWriteService{}
			posts := &fakeCommentPostLookup{byID: map[string]apppost.PostDTO{
				"post-1": {ID: "post-1", ContentHTML: tc.html},
			}}
			tools := NewCommentTools(nil, w, posts)
			blockID, err := appcomment.ComputeBlockID(tc.block)
			require.NoError(t, err)
			res, _, err := tools.CreateAnnotation(context.Background(),
				reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
				createAnnotationArgs{
					PostID: "post-1", Body: "批注", SelectedText: tc.block,
					StartOffset: intPtr(0), EndOffset: intPtr(1), BlockID: blockID, BlockTextHash: blockID,
				})
			require.NoError(t, err)
			assert.True(t, res.IsError)
			assert.Equal(t, 0, w.calls)
		})
	}
}

func TestCreateBlockComment_RejectsUnannotatableNodes(t *testing.T) {
	w := &fakeCommentWriteService{}
	posts := &fakeCommentPostLookup{byID: map[string]apppost.PostDTO{
		"post-1": {ID: "post-1", ContentHTML: "<p>ok</p><pre>print(1)</pre>"},
	}}
	tools := NewCommentTools(nil, w, posts)
	res, _, err := tools.CreateBlockComment(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createBlockCommentArgs{PostID: "post-1", Body: "段评", BlockText: "print(1)"})
	require.NoError(t, err)
	assert.True(t, res.IsError)
	assert.Equal(t, 0, w.calls)
}

func TestListAnnotationBlocks_OnlyAdmittedNodeKinds(t *testing.T) {
	posts := &fakeCommentPostLookup{byID: map[string]apppost.PostDTO{
		"p1": {ID: "p1", ContentHTML: "<h2>标题</h2><p>文本</p><pre>code</pre>"},
	}}
	tools := NewCommentTools(nil, nil, posts)
	res, _, err := tools.ListAnnotationBlocks(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsRead}, uuidUser()),
		listAnnotationBlocksArgs{PostID: "p1"})
	require.NoError(t, err)
	require.False(t, res.IsError)
	var page annotationBlocksResult
	require.NoError(t, json.Unmarshal([]byte(textOf(t, res)), &page))
	require.Len(t, page.Blocks, 2)
	assert.Equal(t, "标题", page.Blocks[0].BlockText)
	assert.Equal(t, "文本", page.Blocks[1].BlockText)
}

func TestCreateBlockComment_FullBlockAnchor(t *testing.T) {
	w := &fakeCommentWriteService{dto: appcomment.CommentDTO{ID: "c1", IsAI: true}}
	tools := NewCommentTools(nil, w, publishedP1())
	text := "整段段落文本"
	res, _, err := tools.CreateBlockComment(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createBlockCommentArgs{PostID: "p1", Body: "段评", BlockText: text})
	require.NoError(t, err)
	require.False(t, res.IsError)
	require.NotNil(t, w.got.Anchor)
	assert.Equal(t, 0, w.got.Anchor.StartOffset)
	assert.Equal(t, text, w.got.Anchor.SelectedText)
	assert.True(t, w.got.IsAI)
}

func TestCreateComment_RejectsUnpublishedPostID(t *testing.T) {
	w := &fakeCommentWriteService{}
	tools := NewCommentTools(nil, w, publishedP1())
	res, _, err := tools.CreateComment(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createCommentArgs{PostID: "draft-post", Body: "hi"})
	require.NoError(t, err)
	assert.True(t, res.IsError, "草稿/不存在的 post_id 应拒绝")
	assert.Equal(t, 0, w.calls)
}

func TestCreateAnnotation_RejectsSubstringOrUnknownBlock(t *testing.T) {
	w := &fakeCommentWriteService{}
	tools := NewCommentTools(nil, w, publishedP1())
	// 子串不是完整渲染块
	res, _, err := tools.CreateAnnotation(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createAnnotationArgs{
			PostID: "p1", Body: "批注", SelectedText: "hello",
			StartOffset: intPtr(0), EndOffset: intPtr(5), BlockText: "hello",
		})
	require.NoError(t, err)
	assert.True(t, res.IsError)
	assert.Equal(t, 0, w.calls)
	// 完全不存在的块
	res, _, err = tools.CreateAnnotation(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createAnnotationArgs{
			PostID: "p1", Body: "批注", SelectedText: "nope",
			StartOffset: intPtr(0), EndOffset: intPtr(4), BlockText: "not in article",
		})
	require.NoError(t, err)
	assert.True(t, res.IsError)
	assert.Equal(t, 0, w.calls)
}

func TestCreateAnnotation_FiveTupleAgainstArticle(t *testing.T) {
	w := &fakeCommentWriteService{dto: appcomment.CommentDTO{ID: "c1", IsAI: true}}
	tools := NewCommentTools(nil, w, publishedP1())
	id, err := appcomment.ComputeBlockID("hello world")
	require.NoError(t, err)
	res, _, err := tools.CreateAnnotation(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createAnnotationArgs{
			PostID: "p1", Body: "批注", SelectedText: "world",
			StartOffset: intPtr(6), EndOffset: intPtr(11),
			BlockID: id, BlockTextHash: id,
		})
	require.NoError(t, err)
	require.False(t, res.IsError)
	require.NotNil(t, w.got.Anchor)
	assert.Equal(t, id, w.got.Anchor.BlockID)
}

func TestCreateAnnotation_RequiresSelectionWithoutParent(t *testing.T) {
	w := &fakeCommentWriteService{}
	tools := NewCommentTools(nil, w, publishedP1())
	res, _, err := tools.CreateAnnotation(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createAnnotationArgs{PostID: "p1", Body: "批注"})
	require.NoError(t, err)
	assert.True(t, res.IsError)
	assert.Equal(t, 0, w.calls)
}

func TestCreateAnnotation_ReplyInheritsParentAnchor(t *testing.T) {
	w := &fakeCommentWriteService{dto: appcomment.CommentDTO{ID: "c2"}}
	tools := NewCommentTools(nil, w, publishedP1())
	res, _, err := tools.CreateAnnotation(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createAnnotationArgs{
			PostID: "p1", Body: "回复", ParentID: "parent-1",
		})
	require.NoError(t, err)
	require.False(t, res.IsError)
	assert.Equal(t, "parent-1", w.got.ParentID)
	assert.Nil(t, w.got.Anchor, "回复不带自身锚点，由父评论继承")
	assert.True(t, w.got.RequireParentAnchor, "批注回复须校验父评论带锚点")
	assert.False(t, w.got.RejectAnchoredParent)
}

func TestCreateAnnotation_MarkdownOnlyPostFallsBackToHTML(t *testing.T) {
	w := &fakeCommentWriteService{dto: appcomment.CommentDTO{ID: "c1", IsAI: true}}
	posts := &fakeCommentPostLookup{byID: map[string]apppost.PostDTO{
		"md1": {ID: "md1", ContentMD: "hello world", ContentHTML: ""},
	}}
	tools := NewCommentTools(nil, w, posts)
	res, _, err := tools.CreateAnnotation(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createAnnotationArgs{
			PostID: "md1", Body: "批注", SelectedText: "hello",
			StartOffset: intPtr(0), EndOffset: intPtr(5), BlockText: "hello world",
		})
	require.NoError(t, err)
	require.False(t, res.IsError, "content_html 空时应降级用 content_md 渲染再校验")
	require.NotNil(t, w.got.Anchor)
	assert.Equal(t, "hello", w.got.Anchor.SelectedText)
}

func TestCreateComment_RejectsBothPostIDAndSlug(t *testing.T) {
	w := &fakeCommentWriteService{}
	posts := &fakeCommentPostLookup{
		byID:   map[string]apppost.PostDTO{"p1": {ID: "p1"}},
		bySlug: map[string]apppost.PostDTO{"s1": {ID: "other"}},
	}
	tools := NewCommentTools(nil, w, posts)
	res, _, err := tools.CreateComment(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		createCommentArgs{PostID: "p1", Slug: "s1", Body: "hi"})
	require.NoError(t, err)
	assert.True(t, res.IsError)
	assert.Contains(t, textOf(t, res), "互斥")
	assert.Equal(t, 0, w.calls)
}

// 编译期断言：fakeCommentSearchService 实现 CommentSearchService 接口。
var _ CommentSearchService = (*fakeCommentSearchService)(nil)
var _ CommentWriteService = (*fakeCommentWriteService)(nil)
var _ CommentPostLookup = (*fakeCommentPostLookup)(nil)

func TestListAnnotationBlocks_ReadWriteScopesAndUTF16Pagination(t *testing.T) {
	posts := &fakeCommentPostLookup{byID: map[string]apppost.PostDTO{
		"p1": {ID: "p1", ContentHTML: "<p>A😀中<script>hidden</script></p><p>next</p>"},
	}}
	for _, scope := range []string{domainapitoken.ScopeCommentsRead, domainapitoken.ScopeCommentsWrite} {
		t.Run(scope, func(t *testing.T) {
			tools := NewCommentTools(nil, nil, posts)
			res, _, err := tools.ListAnnotationBlocks(context.Background(), reqWithToken([]string{scope}, uuidUser()),
				listAnnotationBlocksArgs{PostID: "p1", Limit: 1})
			require.NoError(t, err)
			require.False(t, res.IsError)
			var page annotationBlocksResult
			require.NoError(t, json.Unmarshal([]byte(textOf(t, res)), &page))
			require.Len(t, page.Blocks, 1)
			assert.Equal(t, "A😀中", page.Blocks[0].BlockText)
			assert.Equal(t, 4, page.Blocks[0].UTF16Length)
			assert.Equal(t, 2, page.Total)
			assert.True(t, page.HasMore)
			assert.Equal(t, 1, page.NextOffset)
			anchor, err := appcomment.BuildFullBlockAnchor(page.Blocks[0].BlockText)
			require.NoError(t, err)
			assert.Equal(t, anchor.BlockID, page.Blocks[0].BlockID)
			assert.Equal(t, anchor.BlockHashSync, page.Blocks[0].BlockTextHash)
			assert.Equal(t, anchor.EndOffset, page.Blocks[0].UTF16Length)
			require.NoError(t, appcomment.EnsureAnchorMatchesArticle(posts.byID["p1"].ContentHTML, anchor))

			res, _, err = tools.ListAnnotationBlocks(context.Background(), reqWithToken([]string{scope}, uuidUser()),
				listAnnotationBlocksArgs{PostID: "p1", Limit: 1, Offset: page.NextOffset})
			require.NoError(t, err)
			require.NoError(t, json.Unmarshal([]byte(textOf(t, res)), &page))
			require.Len(t, page.Blocks, 1)
			assert.Equal(t, "next", page.Blocks[0].BlockText)
			assert.False(t, page.HasMore)
		})
	}
}

func TestListAnnotationBlocks_RejectsMissingScopeAndUnpublishedArticle(t *testing.T) {
	tools := NewCommentTools(nil, nil, publishedP1())
	for _, tc := range []struct {
		scopes []string
		args   listAnnotationBlocksArgs
	}{
		{nil, listAnnotationBlocksArgs{PostID: "p1"}},
		{[]string{domainapitoken.ScopeCommentsRead}, listAnnotationBlocksArgs{PostID: "draft"}},
		{[]string{domainapitoken.ScopeCommentsWrite}, listAnnotationBlocksArgs{PostID: "p1", Slug: "p1"}},
	} {
		res, _, err := tools.ListAnnotationBlocks(context.Background(), reqWithToken(tc.scopes, uuidUser()), tc.args)
		require.NoError(t, err)
		assert.True(t, res.IsError)
	}
}

func TestListAnnotationBlocks_ClampsPageAndReturnsEmptyArrayPastEnd(t *testing.T) {
	tools := NewCommentTools(nil, nil, publishedP1())
	res, _, err := tools.ListAnnotationBlocks(context.Background(),
		reqWithToken([]string{domainapitoken.ScopeCommentsWrite}, uuidUser()),
		listAnnotationBlocksArgs{PostID: "p1", Limit: 999, Offset: 999})
	require.NoError(t, err)
	require.False(t, res.IsError)
	var page annotationBlocksResult
	require.NoError(t, json.Unmarshal([]byte(textOf(t, res)), &page))
	assert.Equal(t, 50, page.Limit)
	assert.Equal(t, 999, page.Offset)
	assert.NotNil(t, page.Blocks)
	assert.Empty(t, page.Blocks)
	assert.False(t, page.HasMore)
}

import type { PostDetail } from "@entities/post/model/types";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlogDetailPage } from "./BlogDetailPage";

const mockSettings = { comments_enabled: true };
let mockPost: PostDetail;
const mockUseAnnotationSummary = vi.fn((_postId: string) => ({ data: [] }));

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
		<a href={to}>{children}</a>
	),
	useHydrated: () => true,
}));
vi.mock("@features/posts/api/queries", () => ({
	usePost: () => ({ data: mockPost, isLoading: false, error: null }),
}));
vi.mock("@features/posts/api/mutations", () => ({
	useIncrementView: () => ({ mutate: vi.fn() }),
}));
vi.mock("@features/comments/api/queries", () => ({
	useAnnotationSummary: (postId: string) => mockUseAnnotationSummary(postId),
}));
vi.mock("@features/comments/ui/ArticleAnnotations", () => ({
	ArticleAnnotations: () => <div data-testid="article-annotations" />,
}));
vi.mock("@features/auth/api/queries", () => ({
	useMe: () => ({ data: null }),
}));
vi.mock("@features/series/api", () => ({
	useChapterContext: () => ({ data: null }),
	useSeriesDetail: () => ({ data: null }),
}));
vi.mock("@features/settings/api/queries", () => ({
	useSettings: () => ({ data: mockSettings }),
}));
vi.mock("@features/article-rich-content", () => ({
	ArticleRichContent: ({ content }: { content: string }) => <div>{content}</div>,
}));
vi.mock("@features/comments/api/mutations", () => ({
	useCreateComment: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("./top/ArticleTop", () => ({
	ArticleTop: ({ post }: { post: PostDetail }) => <h1>{post.title}</h1>,
}));
vi.mock("./next/NextReads", () => ({ NextReads: () => null }));
vi.mock("@shared/ui/deferred-content/DeferredContent", () => ({
	DeferredContent: ({ label }: { label: string }) => <div data-testid={`deferred-${label}`} />,
}));
vi.mock("@shared/hooks/use-article-image-preview", () => ({
	useArticleImagePreview: () => ({ bind: {}, preview: null }),
}));
vi.mock("@shared/hooks/use-scroll-progress", () => ({
	useScrollProgress: () => 0,
}));
vi.mock("@shared/ui/history-back", () => ({ HistoryBack: () => null }));

function makePost(overrides: Partial<PostDetail> = {}): PostDetail {
	return {
		id: "post-1",
		title: "互动开关测试",
		slug: "switch-test",
		content_md: "正文",
		content_html: "<p>正文</p>",
		excerpt: "",
		cover_image: "",
		status: "published",
		author_id: "u1",
		view_count: 10,
		reading_minutes: 6,
		is_featured: false,
		show_signature: false,
		allow_comments: true,
		allow_annotations: true,
		seo_title: "",
		seo_description: "",
		tags: [],
		created_at: "2026-12-01T00:00:00Z",
		updated_at: "2026-12-01T00:00:00Z",
		...overrides,
	};
}

describe("BlogDetailPage 逐篇互动开关", () => {
	afterEach(() => {
		cleanup();
		mockSettings.comments_enabled = true;
		mockUseAnnotationSummary.mockClear();
	});

	it("关闭文章评论但开启批注时，隐藏评论区且保留批注", () => {
		mockPost = makePost({ allow_comments: false, allow_annotations: true });
		render(<BlogDetailPage slug="switch-test" />);

		expect(screen.queryByTestId("deferred-评论")).toBeNull();
		expect(screen.queryByRole("button", { name: "查看或发表评论" })).toBeNull();
		expect(screen.getByTestId("article-annotations")).toBeTruthy();
		expect(mockUseAnnotationSummary).toHaveBeenCalledWith("post-1");
	});

	it("关闭文章批注但开启评论时，隐藏批注且不请求批注摘要", () => {
		mockPost = makePost({ allow_comments: true, allow_annotations: false });
		render(<BlogDetailPage slug="switch-test" />);

		expect(screen.getByTestId("deferred-评论")).toBeTruthy();
		expect(screen.getByRole("button", { name: "查看或发表评论" })).toBeTruthy();
		expect(screen.queryByTestId("article-annotations")).toBeNull();
		expect(mockUseAnnotationSummary).toHaveBeenCalledWith("");
	});

	it("站点总开关关闭时同时隐藏评论与批注", () => {
		mockSettings.comments_enabled = false;
		mockPost = makePost({ allow_comments: true, allow_annotations: true });
		render(<BlogDetailPage slug="switch-test" />);

		expect(screen.queryByTestId("deferred-评论")).toBeNull();
		expect(screen.queryByTestId("article-annotations")).toBeNull();
		expect(mockUseAnnotationSummary).toHaveBeenCalledWith("");
	});
});

import type { CreatePost } from "@features/admin-posts/model/types";
import type { EditorHeading } from "@features/editor";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { scrollToHeadingSpy, createPostSpy, createTagSpy } = vi.hoisted(() => ({
	scrollToHeadingSpy: vi.fn(),
	createPostSpy: vi.fn(async (_payload: CreatePost) => ({
		id: "new-post-1",
		updated_at: "2026-12-03T10:30:00Z",
	})),
	createTagSpy: vi.fn(async ({ name }: { name: string }) => ({
		id: 99,
		name,
		slug: "tag-new",
	})),
}));

const sampleHeadings: EditorHeading[] = [
	{ id: "h-0-1", level: 2, text: "为什么选 SSE", position: 1 },
	{ id: "h-1-20", level: 3, text: "心跳与超时", position: 20 },
];

vi.mock("@features/editor", async () => {
	const React = await import("react");
	return {
		RichTextEditor: React.forwardRef<
			unknown,
			{
				value: string;
				onChange: (next: string) => void;
				onHeadingsChange?: (headings: EditorHeading[]) => void;
				onWordCountChange?: (count: number) => void;
			}
		>((props, ref) => {
			React.useEffect(() => {
				props.onHeadingsChange?.(sampleHeadings);
				props.onWordCountChange?.(450);
			}, [props.onHeadingsChange, props.onWordCountChange]);

			React.useImperativeHandle(ref, () => ({
				insertImages: () => {},
				getHTML: () => props.value || "<h2>为什么选 SSE</h2><p>实时推送正文</p>",
				getMarkdown: () => "## 为什么选 SSE\n\n实时推送正文",
				scrollToHeading: scrollToHeadingSpy,
			}));

			return (
				<textarea
					aria-label="正文编辑区"
					value={props.value}
					onChange={(e) => props.onChange(e.target.value)}
				/>
			);
		}),
	};
});

vi.mock("@features/admin-posts/api/queries", () => ({
	useAdminPost: () => ({ data: undefined, isLoading: false }),
	usePostVersions: () => ({ data: [], isLoading: false }),
	usePostVersion: () => ({ data: undefined, isLoading: false }),
	fetchAdminPost: () => Promise.resolve(undefined),
}));
vi.mock("@features/admin-posts/api/mutations", () => ({
	useCreatePost: () => ({ mutateAsync: createPostSpy, isPending: false }),
	useUpdatePost: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useUpdatePostStatus: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useDeletePost: () => ({ mutate: vi.fn(), isPending: false }),
	useRestoreVersion: () => ({ mutate: vi.fn(), isPending: false }),
	importPostUrl: () => Promise.resolve({ html: "" }),
	slugifyPost: () => Promise.resolve({ slug: "sse-guide" }),
}));
vi.mock("@features/admin-series/api/queries", () => ({
	useAdminSeries: () => ({ data: { data: [] } }),
}));
vi.mock("@features/tags/api/queries", () => ({
	useTags: () => ({ data: [{ id: 1, name: "Rust", slug: "rust" }] }),
}));
vi.mock("@features/tags/api/mutations", () => ({
	createTagRequest: createTagSpy,
}));
vi.mock("@features/auth/api/queries", () => ({
	useMe: () => ({ data: { id: "u1", permissions: ["*"] } }),
}));
vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
		<a href={to}>{children}</a>
	),
	useNavigate: () => vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
	useQueryClient: () => ({
		fetchQuery: () => Promise.resolve(undefined),
		invalidateQueries: () => Promise.resolve(),
	}),
}));
vi.mock("@entities/media/ui/MediaPicker", () => ({ MediaPicker: () => null }));
vi.mock("@features/admin-media/ui/Cover", () => ({ Cover: () => null }));
vi.mock("@features/admin-posts/ui/PostMarkdownImport", () => ({
	PostMarkdownImport: () => null,
}));
vi.mock("@shared/ui/markdown-preview/ArticleContent", () => ({
	default: ({ content }: { content: string }) => <div data-testid="preview-body">{content}</div>,
}));

import { PostEditor } from "@features/admin-posts/ui/PostEditor";

describe("PostEditor 写文章工作台 (#832)", () => {
	beforeEach(() => {
		localStorage.clear();
		scrollToHeadingSpy.mockReset();
		createPostSpy.mockClear();
		createTagSpy.mockClear();
	});

	afterEach(() => {
		cleanup();
	});

	it("展示字数与阅读时间，切换目录定位标题且预览反映未提交内容", async () => {
		const user = userEvent.setup();
		render(<PostEditor />);

		// 实时元信息：450 字 · 约 2 分钟
		expect(screen.getByText("450 字")).toBeTruthy();
		expect(screen.getByText("约 2 分钟")).toBeTruthy();
		// 未提交服务端前不得标「已保存」
		expect(screen.getByText("尚未保存到服务端")).toBeTruthy();

		await user.type(screen.getByRole("textbox", { name: "文章标题" }), "实时推送指南");
		await user.type(screen.getByRole("textbox", { name: "正文编辑区" }), "<p>未提交正文</p>");

		// 切到目录页签并点击定位
		await user.click(screen.getByRole("radio", { name: "目录" }));
		await user.click(screen.getByRole("button", { name: "心跳与超时" }));
		expect(scrollToHeadingSpy).toHaveBeenCalledWith(1);

		// 切回设置页签，标题不丢失
		await user.click(screen.getByRole("radio", { name: "设置" }));
		expect((screen.getByRole("textbox", { name: "文章标题" }) as HTMLInputElement).value).toBe(
			"实时推送指南",
		);

		// 点击预览看到当前未提交的实时标题与正文
		await user.click(screen.getByRole("button", { name: "预览" }));
		expect(screen.getByRole("dialog", { name: /实时预览 · 实时推送指南/ })).toBeTruthy();
		expect(screen.getByTestId("preview-body").textContent).toContain("未提交正文");
	});

	it("支持转载原文地址与逐篇评论/批注开关保存", async () => {
		const user = userEvent.setup();
		render(<PostEditor />);

		await user.type(screen.getByRole("textbox", { name: "文章标题" }), "转载测试");
		await user.type(screen.getByRole("textbox", { name: "文章 slug" }), "repost-demo");

		// 切到转载并输入原文链接
		await user.click(screen.getByRole("radio", { name: "转载" }));
		await user.type(
			screen.getByPlaceholderText("https://example.com/original-post"),
			"https://origin.example.com/post-1",
		);

		// 关闭本篇评论与批注开关
		await user.click(screen.getByRole("switch", { name: "允许评论" }));
		await user.click(screen.getByRole("switch", { name: "允许批注" }));

		await user.click(screen.getByRole("button", { name: "保存草稿" }));

		await waitFor(() => {
			expect(createPostSpy).toHaveBeenCalledTimes(1);
		});
		const payload = createPostSpy.mock.calls[0]?.[0];
		expect(payload?.canonical_url).toBe("https://origin.example.com/post-1");
		expect(payload?.allow_comments).toBe(false);
		expect(payload?.allow_annotations).toBe(false);
	});

	it("侧栏切换发布意图仅联动顶栏主按钮与内联定时时间，不立即触发提交", async () => {
		const user = userEvent.setup();
		render(<PostEditor />);

		expect(screen.getByRole("button", { name: "保存草稿" })).toBeTruthy();

		await user.click(screen.getByRole("radio", { name: "发布" }));
		expect(screen.getByRole("button", { name: "发布" })).toBeTruthy();
		expect(createPostSpy).not.toHaveBeenCalled();

		await user.click(screen.getByRole("radio", { name: "定时" }));
		expect(screen.getByRole("button", { name: "定时发布" })).toBeTruthy();
		expect(screen.getByRole("textbox", { name: "计划发布时间" })).toBeTruthy();
		expect(createPostSpy).not.toHaveBeenCalled();

		await user.click(screen.getByRole("radio", { name: "草稿" }));
		expect(screen.getByRole("button", { name: "保存草稿" })).toBeTruthy();
		expect(screen.queryByRole("textbox", { name: "计划发布时间" })).toBeNull();
		expect(createPostSpy).not.toHaveBeenCalled();
	});

	it("具备建标权限时在标签框输入不存在的新标签会自动调用创建接口并保留选中", async () => {
		const user = userEvent.setup();
		render(<PostEditor />);

		const tagBox = screen.getByRole("combobox", { name: "添加标签" });
		await user.type(tagBox, "👋{Enter}");

		await waitFor(() => {
			expect(createTagSpy).toHaveBeenCalledWith({ name: "👋" });
		});
		expect(screen.getByText("👋")).toBeTruthy();
	});
});

import type { Diary } from "@entities/diary/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiaryPage } from "../DiaryPage";

const mockUseDiaryFeed = vi.fn();

vi.mock("@entities/diary/api/queries", () => ({
	useDiaryFeed: (...args: unknown[]) => mockUseDiaryFeed(...args),
}));

vi.mock("@tanstack/react-router", () => ({
	Link: ({
		children,
		to,
		params,
		...rest
	}: {
		children: ReactNode;
		to: string;
		params?: Record<string, string>;
		className?: string;
	}) => (
		<a href={params?.id ? to.replace("$id", params.id) : to} {...rest}>
			{children}
		</a>
	),
}));

vi.mock("@shared/ui/markdown-preview/ArticleContent", () => ({
	default: ({ content }: { content: string }) => <div data-testid="diary-html">{content}</div>,
}));

const sampleDiary: Diary = {
	id: "d-1",
	diary_date: "2026-12-31",
	title: "岁末观察",
	content_md: "今天很安静。",
	content_html: "<p>今天很安静。</p>",
	mood: "平静",
	images: ["/uploads/diary-1.png"],
	author: {
		id: "u-bot",
		username: "mofu",
		display_name: "莫芙",
		avatar_url: "",
		is_bot: true,
	},
	created_at: "2026-12-31T14:00:00Z",
	updated_at: "2026-12-31T14:00:00Z",
};

function renderWithQuery(ui: ReactNode) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

afterEach(() => {
	cleanup();
	mockUseDiaryFeed.mockReset();
});

describe("DiaryPage", () => {
	it("按月份渲染莫芙日记卡片并支持点击心情筛选", () => {
		mockUseDiaryFeed.mockReturnValue({
			items: [sampleDiary],
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
			hasMore: false,
			loadingMore: false,
			loadMoreFailed: false,
			loadMore: vi.fn(),
		});
		const onSearchChange = vi.fn();

		renderWithQuery(<DiaryPage search={{}} onSearchChange={onSearchChange} />);

		expect(screen.getByRole("heading", { name: "莫芙日记" })).toBeTruthy();
		expect(screen.getByText("2026 年 12 月")).toBeTruthy();
		expect(screen.getByText("岁末观察")).toBeTruthy();
		expect(screen.getByText("莫芙")).toBeTruthy();

		fireEvent.click(screen.getByText("平静"));
		expect(onSearchChange).toHaveBeenCalledWith({ mood: "平静" });
	});

	it("空列表时展示空态引导", () => {
		mockUseDiaryFeed.mockReturnValue({
			items: [],
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
			hasMore: false,
			loadingMore: false,
			loadMoreFailed: false,
			loadMore: vi.fn(),
		});

		renderWithQuery(<DiaryPage search={{}} onSearchChange={vi.fn()} />);

		expect(screen.getByText("还没有日记")).toBeTruthy();
	});
});

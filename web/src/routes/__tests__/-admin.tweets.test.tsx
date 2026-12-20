import type { Tweet } from "@entities/tweet/model/types";
import type { AdminTweetQuery } from "@features/admin-tweets/model/types";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "../admin.tweets";

let capturedQuery: AdminTweetQuery | null = null;
let mockTweets: Tweet[] = [];
const pinMutate = vi.fn();
const hideMutate = vi.fn();
const deleteMutate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({ options }),
	Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
		<a href={to}>{children}</a>
	),
}));

vi.mock("@features/admin-tweets/api/queries", () => ({
	useAdminTweets: (query: AdminTweetQuery & { page?: number; limit?: number }) => {
		capturedQuery = query;
		return {
			data: {
				data: mockTweets,
				pagination: { page: 1, limit: 30, total: mockTweets.length, total_pages: 1 },
			},
			isLoading: false,
			error: null,
			refetch: vi.fn(),
		};
	},
	useAdminTweetCounts: () => ({
		data: { all: 3, mine: 1, others: 2, hidden: 1, external: 0 },
	}),
	usePinTweet: () => ({ mutate: pinMutate, isPending: false }),
	useSetTweetsHidden: () => ({ mutate: hideMutate, isPending: false }),
	useDeleteTweets: () => ({ mutate: deleteMutate, isPending: false }),
}));

vi.mock("@features/auth/api/queries", () => ({ useMe: () => ({ data: { id: "me" } }) }));
vi.mock("@features/auth/hooks/usePermissions", () => ({ useHasPermission: () => true }));
vi.mock("@features/tweets/ui/TweetComposer", () => ({
	TweetComposer: () => <form aria-label="发布推文" />,
}));

function tweet(overrides: Partial<Tweet>): Tweet {
	return {
		id: "t1",
		author: { id: "me", username: "xunrua", avatar_url: "" },
		content: "桂花开了，整条巷子都是甜的。",
		images: [],
		like_count: 48,
		is_liked: false,
		comment_count: 12,
		quote_count: 0,
		view_count: 0,
		created_at: "2026-12-19T08:00:00Z",
		link_cards: [],
		pinned: false,
		hidden: false,
		...overrides,
	};
}

const PageComponent = Route.options.component as React.ComponentType;

describe("/admin/tweets 推文管理", () => {
	beforeEach(() => {
		capturedQuery = null;
		pinMutate.mockReset();
		hideMutate.mockReset();
		deleteMutate.mockReset();
		mockTweets = [
			tweet({ id: "mine", pinned: true }),
			tweet({
				id: "spam",
				author: { id: "reader", username: "seo88", avatar_url: "" },
				content: "优质外链代发",
				like_count: 0,
				comment_count: 0,
			}),
		];
	});

	afterEach(cleanup);

	it("分组带数量，行里展示作者、置顶、互动与状态", () => {
		render(<PageComponent />);
		expect(screen.getByRole("tab", { name: /全部\s*3/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /读者的\s*2/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /已隐藏\s*1/ })).toBeTruthy();
		expect(screen.getByText("置顶")).toBeTruthy();
		expect(screen.getByText("48 赞 · 12 评")).toBeTruthy();
		expect(screen.getAllByText("公开")).toHaveLength(2);
		expect(capturedQuery?.tab).toBe("all");
	});

	it("自己的推文可以取消置顶，读者的推文只能隐藏或删除", async () => {
		const user = userEvent.setup();
		render(<PageComponent />);
		await user.click(screen.getByRole("button", { name: /更多操作：桂花开了/ }));
		await user.click(await screen.findByRole("menuitem", { name: "取消置顶" }));
		expect(pinMutate).toHaveBeenCalledWith({ id: "mine", pinned: true });

		await user.click(screen.getByRole("button", { name: /更多操作：优质外链代发/ }));
		expect(screen.queryByRole("menuitem", { name: "置顶" })).toBeNull();
		await user.click(await screen.findByRole("menuitem", { name: "隐藏" }));
		expect(hideMutate).toHaveBeenCalledWith({ ids: ["spam"], hidden: true }, expect.anything());
	});

	it("切到已隐藏分组按分组请求，并能恢复显示", async () => {
		const user = userEvent.setup();
		mockTweets = [tweet({ id: "gone", hidden: true, content: "隐藏的那条" })];
		render(<PageComponent />);
		await user.click(screen.getByRole("tab", { name: /已隐藏/ }));
		expect(capturedQuery?.tab).toBe("hidden");
		expect(screen.getByRole("cell", { name: "已隐藏" })).toBeTruthy();
		await user.click(screen.getByRole("button", { name: /更多操作：隐藏的那条/ }));
		await user.click(await screen.findByRole("menuitem", { name: "恢复显示" }));
		expect(hideMutate).toHaveBeenCalledWith(
			{ ids: ["gone"], hidden: false },
			expect.anything(),
		);
	});
});

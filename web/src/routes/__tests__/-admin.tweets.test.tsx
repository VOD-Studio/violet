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
const deleteOwnMutate = vi.fn();
const withdrawMutate = vi.fn();
let denied = new Set<string>();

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
	useDeleteOwnTweet: () => ({ mutate: deleteOwnMutate, isPending: false }),
	useWithdrawExternalTweet: () => ({ mutate: withdrawMutate, isPending: false }),
}));

vi.mock("@features/auth/api/queries", () => ({ useMe: () => ({ data: { id: "me" } }) }));
vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => !denied.has(code),
}));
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
		deleteOwnMutate.mockReset();
		withdrawMutate.mockReset();
		denied = new Set();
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

	it("外站转发分清本站转发者与 X 原作者，可下架共享原文", async () => {
		const user = userEvent.setup();
		mockTweets = [
			tweet({
				id: "share",
				author: { id: "reader", username: "lin", avatar_url: "" },
				content: "这条说得好",
				like_count: 3,
				comment_count: 1,
				external_tweet: {
					id: "ext-1",
					source_id: "1800000000000000000",
					canonical_url: "https://x.com/jack/status/1800000000000000000",
					snapshot_version: "v1",
					availability: "available",
					snapshot: {
						author: { id: "x1", name: "Jack", handle: "jack", url: "", avatar_url: "" },
						text: "原文",
						segments: null,
						published_at: "2026-12-01T00:00:00Z",
						completeness: "complete",
						media: null,
						warnings: null,
					},
				},
			}),
		];
		render(<PageComponent />);
		expect(screen.getByRole("tab", { name: /含外站转发/ })).toBeTruthy();
		expect(screen.getByText("lin")).toBeTruthy();
		expect(screen.getByText("X 原文作者：Jack @jack")).toBeTruthy();
		expect(screen.getByTitle("本站 3 个赞 · 1 条评论")).toBeTruthy();
		await user.click(screen.getByRole("button", { name: /更多操作：这条说得好/ }));
		await user.click(await screen.findByRole("menuitem", { name: "下架共享原文" }));
		await user.click(await screen.findByRole("button", { name: "下架原文" }));
		expect(withdrawMutate).toHaveBeenCalledWith({ externalId: "ext-1" }, expect.anything());
	});

	it("读者的分组注明含 Bot", async () => {
		const user = userEvent.setup();
		render(<PageComponent />);
		await user.click(screen.getByRole("tab", { name: /读者的/ }));
		expect(
			screen.getByText("其他账号发的本站推文，含 Bot 发布的，不含外站转发。"),
		).toBeTruthy();
	});

	it("没有删除他人推文的权限时，只能删除自己的推文", async () => {
		const user = userEvent.setup();
		denied = new Set(["tweet:delete-any"]);
		render(<PageComponent />);
		await user.click(screen.getByRole("button", { name: /更多操作：优质外链代发/ }));
		expect(screen.queryByRole("menuitem", { name: "删除" })).toBeNull();
		await user.keyboard("{Escape}");

		await user.click(screen.getByRole("button", { name: /更多操作：桂花开了/ }));
		await user.click(await screen.findByRole("menuitem", { name: "删除" }));
		await user.click(await screen.findByRole("button", { name: "删除" }));
		expect(deleteOwnMutate).toHaveBeenCalledWith({ id: "mine" }, expect.anything());
		expect(deleteMutate).not.toHaveBeenCalled();
	});
});

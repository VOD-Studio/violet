import type { UserDTO } from "@entities/user/model/types";
import { publicActivityOptions } from "@features/profile/api/public-profile";
import type { PublicActivity, PublicProfile } from "@features/profile/model/public-profile";
import { ApiError } from "@shared/api/error";
import { apiGet, apiGetPaged, apiPatch } from "@shared/api/request";
import type { PagedResponse } from "@shared/api/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "../$username.index";

const navigate = vi.fn();
const createChat = vi.fn();
let viewer: Pick<UserDTO, "id" | "username" | "email"> | null = null;
vi.mock("@shared/api/request", () => ({
	apiGet: vi.fn(),
	apiGetPaged: vi.fn(),
	apiPatch: vi.fn(),
}));
vi.mock("@features/auth/api/queries", () => ({ useMe: () => ({ data: viewer }) }));
vi.mock("@features/chat/api/queries", () => ({
	useCreateChatConversation: () => ({ mutateAsync: createChat, isPending: false }),
}));
vi.mock("@entities/resume/api/queries", () => ({ useUserPublicResume: () => ({}) }));
vi.mock("@features/profile/ui/ProfileCoverSection", () => ({
	ProfileCoverSection: () => <div>横幅编辑</div>,
}));
vi.mock("@tanstack/react-router", async () => ({
	...(await vi.importActual("@tanstack/react-router")),
	useNavigate: () => navigate,
	Link: ({
		children,
		to,
		params: _params,
		search,
		resetScroll: _scroll,
		...props
	}: {
		to: string;
		children?: ReactNode;
		params?: unknown;
		search?: unknown;
		resetScroll?: boolean;
	} & AnchorHTMLAttributes<HTMLAnchorElement>) => (
		<a href={`${to}${hrefOf(search)}`} {...props}>
			{children}
		</a>
	),
}));

function hrefOf(search: unknown) {
	const entries = Object.entries(search ?? {}).filter(([, value]) => value);
	return entries.length ? `?${new URLSearchParams(entries as [string, string][])}` : "";
}

const profile: PublicProfile = {
	id: "alice-id",
	username: "alice",
	display_name: "Alice",
	avatar_url: "",
	cover_url: "",
	bio: "公开简介",
	created_at: "2026-01-01T00:00:00Z",
	location: "杭州",
	website: "https://example.com",
	public_reading_preferences: ["Go"],
	show_comments: true,
	show_annotations: true,
	stats: {
		posts: 23,
		tweets: 31,
		comments: 42,
		annotations: 9,
		received_likes: 100,
		received_reactions: 7,
	},
	activity: {
		timezone: "UTC",
		start_date: "2026-05-18",
		end_date: "2026-11-18",
		total: 12,
		days: [
			{ date: "2026-11-17", count: 0 },
			{ date: "2026-11-18", count: 12 },
		],
	},
};
const activity: PublicActivity = {
	id: "a1",
	type: "annotation",
	title: "真实文章",
	body: "公开批注",
	selected_text: "原文选区",
	url: "/blog/real-post",
	cover_image: "",
	images: [],
	created_at: "2026-11-18T10:00:00Z",
};
const page: PagedResponse<PublicActivity> = {
	data: [activity],
	pagination: { limit: 20, has_more: true, next_cursor: "next-page" },
};

function wrapper(client: QueryClient) {
	return ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={client}>{children}</QueryClientProvider>
	);
}
function prepare(
	search: { tab?: "annotations" | "posts"; cursor?: string } = {},
	data: PublicProfile = profile,
) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	vi.mocked(apiGet).mockResolvedValue(data);
	vi.mocked(apiGetPaged).mockResolvedValue(page);
	vi.spyOn(Route, "useParams").mockReturnValue({ username: "alice" });
	vi.spyOn(Route, "useSearch").mockReturnValue(search);
	vi.spyOn(Route, "useLoaderData").mockReturnValue({ profile: data, page });
	vi.spyOn(Route, "useNavigate").mockReturnValue(navigate);
	const Component = Route.options.component as React.ComponentType;
	render(<Component />, { wrapper: wrapper(client) });
	return client;
}

beforeEach(() => {
	vi.clearAllMocks();
	viewer = null;
});

describe("公开主页", () => {
	it("直接访问分类和游标时预取同一份可水合数据，并保留真正的 404", async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		vi.mocked(apiGet).mockResolvedValue(profile);
		vi.mocked(apiGetPaged).mockResolvedValue(page);
		const loader = Route.options.loader as (args: {
			context: { queryClient: QueryClient };
			params: { username: string };
			deps: { tab: "annotations"; cursor: string };
		}) => Promise<{ profile: PublicProfile; page: PagedResponse<PublicActivity> }>;
		const loaded = await loader({
			context: { queryClient: client },
			params: { username: "alice" },
			deps: { tab: "annotations", cursor: "previous-page" },
		});
		expect(loaded.page.data[0].selected_text).toBe("原文选区");
		expect(
			client.getQueryData(
				publicActivityOptions("alice", "annotations", "previous-page").queryKey,
			),
		).toEqual(page);
		expect(apiGetPaged).toHaveBeenCalledWith(
			"/users/alice/activity",
			expect.objectContaining({
				params: { tab: "annotations", cursor: "previous-page", limit: 20 },
			}),
		);
		client.clear();
		vi.mocked(apiGet).mockRejectedValue(
			new ApiError({ status: 404, error: "NOT_FOUND", message: "已注销" }),
		);
		await expect(
			loader({
				context: { queryClient: client },
				params: { username: "alice" },
				deps: { tab: "annotations", cursor: "" },
			}),
		).rejects.toMatchObject({ isNotFound: true });
	});

	it("匿名只看到公开资料和全量统计，批注保留选区与来源，每个分类是一个链接", async () => {
		prepare({ tab: "annotations" });
		expect(await screen.findByText("Alice")).toBeTruthy();
		expect(screen.getByText("原文选区")).toBeTruthy();
		expect(screen.getByText("真实文章").closest("a")?.getAttribute("href")).toBe("/blog/$slug");
		expect(screen.getByText("100")).toBeTruthy();
		expect(screen.queryByText("编辑公开的资料")).toBeNull();
		const tabs = within(screen.getByRole("group", { name: "内容分类" }));
		expect(tabs.getByRole("link", { name: "文章" }).getAttribute("href")).toBe(
			"/users/$username?tab=posts",
		);
		expect(tabs.getByRole("link", { name: "批注" }).getAttribute("aria-current")).toBe("page");
		const originalURL = window.location.href;
		const target = "/users/alice?tab=annotations#activity";
		window.history.replaceState(null, "", target);
		try {
			fireEvent.click(screen.getByRole("button", { name: "私信" }));
			expect(navigate).toHaveBeenCalledWith({ to: "/login", search: { redirect: target } });
		} finally {
			window.history.replaceState(null, "", originalURL);
		}
	});

	it("本人可清除明确公开的偏好，更多里可以换封面", async () => {
		viewer = { id: profile.id, username: profile.username, email: "private@example.com" };
		vi.mocked(apiPatch).mockResolvedValue({ ...viewer, public_reading_preferences: [] });
		prepare();
		fireEvent.keyDown(screen.getByRole("button", { name: "更多" }), { key: "Enter" });
		fireEvent.click(await screen.findByRole("menuitem", { name: "换封面" }));
		expect(await screen.findByText("横幅编辑")).toBeTruthy();
		fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
		expect(screen.queryByRole("button", { name: "私信" })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "编辑公开的资料" }));
		fireEvent.change(screen.getByRole("textbox", { name: "常读主题" }), {
			target: { value: "" },
		});
		fireEvent.click(screen.getByRole("button", { name: "保存公开资料" }));
		await waitFor(() =>
			expect(apiPatch).toHaveBeenCalledWith("/auth/profile", {
				location: "杭州",
				website: "https://example.com",
				public_reading_preferences: [],
				show_comments: true,
				show_annotations: true,
			}),
		);
		expect(screen.queryByText("private@example.com")).toBeNull();
	});

	it("本人关闭批注展示后提交开关，访客看不到批注页签与计数", async () => {
		viewer = { id: profile.id, username: profile.username, email: "private@example.com" };
		vi.mocked(apiPatch).mockResolvedValue({ ...viewer });
		prepare();
		fireEvent.click(screen.getByRole("button", { name: "编辑公开的资料" }));
		fireEvent.click(screen.getByRole("switch", { name: "批注" }));
		fireEvent.click(screen.getByRole("button", { name: "保存公开资料" }));
		await waitFor(() =>
			expect(apiPatch).toHaveBeenCalledWith(
				"/auth/profile",
				expect.objectContaining({ show_comments: true, show_annotations: false }),
			),
		);
		cleanup();

		viewer = null;
		prepare({ tab: "annotations" }, { ...profile, show_annotations: false });
		expect(screen.queryByRole("link", { name: "批注" })).toBeNull();
		expect(screen.queryByRole("link", { name: /^批注 / })).toBeNull();
		expect(screen.getByRole("link", { name: "评论" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "动态" }).getAttribute("aria-current")).toBe(
			"page",
		);
	});

	it("隐藏页签的旧分页链接回到全部动态第一页，不带旧游标", async () => {
		const hidden = { ...profile, show_annotations: false };
		prepare({ tab: "annotations", cursor: "annotation-cursor" }, hidden);
		await waitFor(() =>
			expect(apiGetPaged).toHaveBeenCalledWith(
				"/users/alice/activity",
				expect.objectContaining({ params: { tab: "all", limit: 20 } }),
			),
		);
		expect(apiGetPaged).not.toHaveBeenCalledWith(
			"/users/alice/activity",
			expect.objectContaining({
				params: expect.objectContaining({ cursor: "annotation-cursor" }),
			}),
		);
		expect(screen.queryByRole("link", { name: "回到最新" })).toBeNull();
		cleanup();

		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		vi.mocked(apiGet).mockResolvedValue(hidden);
		const loader = Route.options.loader as (args: {
			context: { queryClient: QueryClient };
			params: { username: string };
			deps: { tab: "annotations"; cursor: string };
		}) => Promise<unknown>;
		await loader({
			context: { queryClient: client },
			params: { username: "alice" },
			deps: { tab: "annotations", cursor: "annotation-cursor" },
		});
		expect(
			client.getQueryData(publicActivityOptions("alice", "all", undefined).queryKey),
		).toEqual(page);
	});
});

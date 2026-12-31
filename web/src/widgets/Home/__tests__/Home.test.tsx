import type { Post } from "@entities/post/model/types";
import { apiGet, apiGetPaged } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Home } from "../Home";

vi.mock("@shared/api/request", async (original) => ({
	...(await original<typeof import("@shared/api/request")>()),
	apiGet: vi.fn(),
	apiGetPaged: vi.fn(),
}));

const posts = Array.from(
	{ length: 9 },
	(_, index) =>
		({
			id: `p${index}`,
			slug: `post-${index}`,
			title: `文章 ${index}`,
			excerpt: "",
			cover_image: "",
			tags: ["前端"],
			is_featured: index === 3,
			reading_minutes: 4,
			published_at: "2026-12-20T08:00:00Z",
		}) as unknown as Post,
);
const series = {
	slug: "water",
	title: "水面渲染",
	description: "",
	chapter_count: 4,
	latest_chapter_at: "2026-12-20T08:00:00Z",
	sections: [],
	root_chapters: [2, 1, 4, 3].map((no) => ({
		post_id: `c${no}`,
		slug: `chapter-${no}`,
		title: `第 ${no} 章`,
		excerpt: "",
		reading_minutes: 3,
		chapter_no: no,
		published_at: "2026-12-20T08:00:00Z",
	})),
};
const page = (data: unknown[], total = data.length) => ({
	data,
	pagination: { page: 1, limit: 12, total, total_pages: 1 },
});

let answers: Record<string, (params?: Record<string, unknown>) => unknown>;
const answer = async (path: string, config?: { params?: Record<string, unknown> }) => {
	const found = answers[path];
	if (!found) throw new Error(`没有准备 ${path} 的数据`);
	return found(config?.params);
};

async function renderHome() {
	const root = createRootRoute();
	const router = createRouter({
		routeTree: root.addChildren([
			createRoute({ getParentRoute: () => root, path: "/", component: Home }),
			createRoute({ getParentRoute: () => root, path: "/blog/$slug", component: () => null }),
		]),
		history: createMemoryHistory({ initialEntries: ["/"] }),
	});
	render(
		<QueryClientProvider
			client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
		>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);
	await screen.findByRole("heading", { name: "最近写的" });
	return router;
}

describe("Home", () => {
	beforeEach(() => {
		answers = {
			"/posts": () => page(posts, 46),
			"/tweets": () => page([]),
			"/series": () => page([series]),
			"/series/water": () => series,
			"/galleries": () => page([]),
		};
		vi.mocked(apiGet).mockImplementation(answer as typeof apiGet);
		vi.mocked(apiGetPaged).mockImplementation(answer as typeof apiGetPaged);
	});
	afterEach(cleanup);

	it("首屏先放精选的一篇，点小的换到前面，再点打开文章", async () => {
		const router = await renderHome();
		expect(await screen.findByRole("heading", { level: 1 })).toHaveProperty(
			"textContent",
			"文章 3",
		);
		const hero = screen.getByRole("region", { name: "最近的文章" });
		fireEvent.click(within(hero).getByRole("button", { name: "文章 1" }));
		fireEvent.click(within(hero).getByRole("button", { name: "读《文章 1》" }));
		await waitFor(() => expect(router.state.location.pathname).toBe("/blog/post-1"));
	});

	it("封面加载失败时换成写着标题的水色封面", async () => {
		answers["/posts"] = () =>
			page(
				posts.map((post) => ({
					...post,
					cover_image: `https://example.test/${post.id}.jpg`,
				})),
			);
		await renderHome();
		const cover = await screen.findByRole("button", { name: "文章 1" });
		const image = cover.querySelector("img");
		if (!image) throw new Error("没有封面");
		fireEvent.error(image);
		expect(cover.querySelector("img")).toBeNull();
		expect(within(cover).getByText("文章 1")).toBeTruthy();
	});

	it("最近写的只列几篇，剩下的给出总数", async () => {
		await renderHome();
		const recent = screen.getByRole("region", { name: "最近写的" });
		await waitFor(() => expect(within(recent).getAllByRole("listitem")).toHaveLength(7));
		expect(within(recent).getByRole("link", { name: "全部 46 篇" })).toBeTruthy();
	});

	it("最近写的按发布时间取，置顶的旧文章只进首屏", async () => {
		const pinned = {
			...posts[0],
			id: "old",
			slug: "old",
			title: "置顶的旧文",
			is_featured: true,
		};
		answers["/posts"] = (params) =>
			params?.sort === "latest"
				? page(posts.map((post) => ({ ...post, is_featured: false })))
				: page([pinned, ...posts]);
		await renderHome();
		expect(await screen.findByRole("heading", { level: 1, name: "置顶的旧文" })).toBeTruthy();
		const recent = screen.getByRole("region", { name: "最近写的" });
		expect(within(recent).getAllByRole("listitem")[0].textContent).toContain("文章 0");
		expect(within(recent).queryByText("置顶的旧文")).toBeNull();
	});

	it("系列按篇目顺序列前几篇，从第一篇开始读", async () => {
		await renderHome();
		const section = await screen.findByRole("region", { name: "水面渲染" });
		expect(
			within(section)
				.getAllByRole("listitem")
				.map((item) => item.querySelector("b")?.textContent),
		).toEqual(["第 1 章", "第 2 章", "第 3 章"]);
		expect(within(section).getByRole("link", { name: "从第一篇读" }).getAttribute("href")).toBe(
			"/blog/chapter-1",
		);
	});

	it("一块没读到只影响自己，原地重试后补上", async () => {
		answers["/tweets"] = () => {
			throw new Error("断了");
		};
		await renderHome();
		const murmurs = screen.getByRole("region", { name: "随口说的" });
		const retry = await within(murmurs).findByRole("button", { name: "再试一次" });
		expect(await screen.findByRole("heading", { level: 1, name: "文章 3" })).toBeTruthy();

		answers["/tweets"] = () => page([]);
		fireEvent.click(retry);
		expect(await within(murmurs).findByText("还没说过什么。")).toBeTruthy();
	});

	it("站里什么都没有时，系列和图集整块不出现", async () => {
		answers["/posts"] = () => page([]);
		answers["/series"] = () => page([]);
		await renderHome();
		expect(await screen.findByText("还没有文章，过些天再来看看。")).toBeTruthy();
		await waitFor(() => {
			expect(screen.queryByRole("region", { name: "系列" })).toBeNull();
			expect(screen.queryByRole("region", { name: "图集" })).toBeNull();
		});
	});
});

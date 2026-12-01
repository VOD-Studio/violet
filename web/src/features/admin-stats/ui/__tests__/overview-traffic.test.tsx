import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { OverviewData } from "../../model/overview";
import { OverviewTraffic } from "../OverviewTraffic";

function snapshot(): OverviewData {
	return {
		today: "2026-03-01",
		days: Array.from({ length: 60 }, (_, i) => ({
			date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
			views: i < 30 ? 1 : i < 53 ? 2 : 4,
			comments: i === 59 ? 3 : 0,
			published: i === 59 ? 5 : 0,
			titles: i === 59 ? ["文章 · 初春", "手记 · 河岸", "图集 · 水鸟"] : [],
		})),
		total_views: 10,
		posts: {
			total: 9,
			draft: 3,
			scheduled: 1,
			published: 5,
			month_new: 1,
			top: [
				{ id: "a", slug: "first", title: "第一篇", views: 3 },
				{ id: "b", slug: "second", title: "第二篇", views: 2 },
				{ id: "c", slug: "third", title: "第三篇", views: 1 },
			],
		},
	};
}

function openOverview(data: OverviewData) {
	const root = createRootRoute();
	const overview = createRoute({
		getParentRoute: () => root,
		path: "/admin",
		component: () => <OverviewTraffic data={data} />,
	});
	const article = createRoute({
		getParentRoute: () => root,
		path: "/blog/$slug",
		component: () => <p>文章正文</p>,
	});
	const list = createRoute({
		getParentRoute: () => root,
		path: "/admin/posts",
		component: () => <p>文章管理</p>,
	});
	const router = createRouter({
		routeTree: root.addChildren([overview, article, list]),
		history: createMemoryHistory({ initialEntries: ["/admin"] }),
	});
	render(<RouterProvider router={router} />);
	return router;
}

it("对照连续的前 7 或 30 天计算环比，切换只替换日桶，不重建累计半环", async () => {
	openOverview(snapshot());
	const article = await screen.findByRole("article", { name: "浏览去向" });
	const arc = within(article).getByRole("img");
	const firstDot = arc.querySelector("circle");
	expect(arc.querySelectorAll("circle")).toHaveLength(287);
	expect(screen.getByText("近 30 天共 74 次浏览")).toBeTruthy();
	expect(screen.getAllByText("+146.7%")).toHaveLength(2);
	fireEvent.click(screen.getByRole("radio", { name: "7 天" }));
	expect(screen.getByText("近 7 天共 28 次浏览")).toBeTruthy();
	expect(screen.getAllByText("+100%")).toHaveLength(2);
	expect(
		within(screen.getByRole("article", { name: "浏览去向" }))
			.getByRole("img")
			.querySelector("circle"),
	).toBe(firstDot);
	expect(
		within(article)
			.getByRole("link", { name: /其他 2 篇.*4.*40%/ })
			.getAttribute("href"),
	).toBe("/admin/posts?status=published");
});

it("方向键和点按查看自然日，发布总数独立于有来源标签的标题摘录", async () => {
	openOverview(snapshot());
	const today = await screen.findByRole("button", { name: "2026-03-01，4 次浏览" });
	fireEvent.keyDown(today, { key: "ArrowLeft" });
	expect(document.activeElement).toBe(
		screen.getByRole("button", { name: "2026-02-28，4 次浏览" }),
	);
	const publication = screen.getByRole("button", { name: /2026-03-01，5 项发布/ });
	fireEvent.click(publication);
	expect(screen.getByText("图集 · 水鸟", { exact: true })).toBeTruthy();
	expect(screen.getByText("另有 2 项发布")).toBeTruthy();
});

it("打开所选图例对应的公开原文，不依赖文章编辑权限", async () => {
	const router = openOverview(snapshot());
	const link = await screen.findByRole("link", { name: /第二篇.*20%/ });
	const first = screen.getByRole("link", { name: /第一篇.*30%/ });
	fireEvent.pointerEnter(first, { pointerType: "mouse" });
	expect(screen.getByRole("img", { name: /高亮：第一篇.*30%/ })).toBeTruthy();
	fireEvent.focus(link);
	expect(screen.getByRole("img", { name: /高亮：第二篇.*20%/ })).toBeTruthy();
	expect(link.getAttribute("href")).toBe("/blog/second");
	fireEvent.click(link);
	expect(await screen.findByText("文章正文")).toBeTruthy();
	expect(router.state.location.pathname).toBe("/blog/second");
});

it("无权不显示文章分布；评论缺权不画零泡，也不妨碍查看公开发布", async () => {
	const data = snapshot();
	openOverview({
		...data,
		posts: undefined,
		days: data.days.map(({ comments: _comments, ...rest }) => rest),
	});
	expect(await screen.findByText("未获评论查看权限")).toBeTruthy();
	expect(
		within(screen.getByRole("group", { name: "每日评论" })).queryByRole("button"),
	).toBeNull();
	expect(screen.queryByRole("article", { name: "浏览去向" })).toBeNull();
	expect(screen.getByRole("button", { name: /2026-03-01，5 项发布/ })).toBeTruthy();
});

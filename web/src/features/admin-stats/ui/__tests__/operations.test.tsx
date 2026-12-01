import { httpClient } from "@shared/api/http";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { addDays, startOfDay } from "date-fns";
import type { ReactElement } from "react";
import { afterEach, expect, it } from "vitest";
import { OverviewQueues } from "../OverviewQueues";
import { PublicationScheduleTile } from "../PublicationScheduleTile";

const originalAdapter = httpClient.defaults.adapter;
afterEach(() => {
	httpClient.defaults.adapter = originalAdapter;
});

function show(ui: ReactElement) {
	const root = createRootRoute();
	const route = createRoute({ getParentRoute: () => root, path: "/", component: () => ui });
	const router = createRouter({
		routeTree: root.addChildren([route]),
		history: createMemoryHistory(),
	});
	const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
	render(
		<QueryClientProvider client={client}>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);
}

it("权限先于角标；聚合失败仍可进入有权的失败队列，不显示旧数量", async () => {
	show(
		<OverviewQueues
			failed
			counts={{ "/admin/subscriptions": 3 }}
			canSee={{ comments: false, friends: false, feeds: true }}
		/>,
	);
	const feed = await screen.findByRole("link", { name: /订阅连续失败/ });
	expect(feed.getAttribute("href")).toBe("/admin/subscriptions?filter=failing");
	expect(screen.getByRole("link", { name: "去处理" }).getAttribute("href")).toBe(
		feed.getAttribute("href"),
	);
	expect(screen.queryByText("评论待审")).toBeNull();
	expect(screen.queryByText("友链申请")).toBeNull();
	expect(screen.getByText("1 类 · 数量未知")).toBeTruthy();
});

it("局部缺键不覆盖已知的 0，也不把部分读数作为总量", async () => {
	show(
		<OverviewQueues
			failed={false}
			counts={{ "/admin/comments": 0 }}
			canSee={{ comments: true, friends: true, feeds: false }}
		/>,
	);
	expect(await screen.findByRole("link", { name: /评论待审.*0/ })).toBeTruthy();
	expect(screen.getByRole("link", { name: /友链申请.*—/ })).toBeTruthy();
	expect(screen.getByText("2 类 · 数量未知")).toBeTruthy();
});

it("本周总量独立于今日分页；今日错误可重试，只能进入自己文章的编辑器", async () => {
	const today = startOfDay(new Date());
	let failToday = true;
	httpClient.defaults.adapter = async (config) => {
		const { scheduled_from, scheduled_before, page } = config.params;
		const isToday =
			scheduled_from === today.toISOString() &&
			scheduled_before === addDays(today, 1).toISOString();
		if (isToday && failToday) throw new Error("日程暂不可用");
		const pageTwo = page === 2;
		const row = {
			id: pageTwo ? "theirs" : "mine",
			author_id: pageTwo ? "someone" : "me",
			title: pageTwo ? "其他作者" : "我的排期",
			scheduled_at: today.toISOString(),
		};
		return {
			config,
			status: 200,
			statusText: "OK",
			headers: {},
			data: {
				data: isToday ? [row] : [],
				meta: { pagination: { page, limit: 7, total: isToday ? 8 : 13, total_pages: 2 } },
			},
		};
	};
	show(<PublicationScheduleTile currentUserId="me" />);
	expect(await screen.findByText("本周 13 篇")).toBeTruthy();
	expect(await screen.findByRole("alert")).toBeTruthy();
	expect(screen.queryByText("这天没有发布安排")).toBeNull();
	failToday = false;
	fireEvent.click(screen.getByRole("button", { name: "重试" }));
	expect((await screen.findByRole("link", { name: /我的排期/ })).getAttribute("href")).toBe(
		"/admin/posts/mine",
	);
	fireEvent.click(screen.getByRole("button", { name: "下一页" }));
	expect(await screen.findByText("其他作者")).toBeTruthy();
	expect(screen.queryByRole("link", { name: /其他作者/ })).toBeNull();
});

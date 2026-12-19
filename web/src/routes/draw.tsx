import { createFileRoute, Outlet } from "@tanstack/react-router";

/**
 * `/draw` 路由壳 — 统一承载 `/draw` 与 `/draw/$code` 的页面元信息，不挂载博客导航、页脚与站点装饰。
 */
export const Route = createFileRoute("/draw")({
	head: () => ({
		meta: [{ title: "幸运抽签" }, { name: "robots", content: "noindex, nofollow, noarchive" }],
	}),
	component: Outlet,
});

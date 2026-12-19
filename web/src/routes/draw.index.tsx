import { LuckyDrawPage } from "@features/lucky-draw/ui/LuckyDrawPage";
import { createFileRoute } from "@tanstack/react-router";

function DrawIndexRoute() {
	return <LuckyDrawPage />;
}

/**
 * `/draw` — 独立纯净抽签页，不挂载博客导航、页脚与站点装饰。
 */
export const Route = createFileRoute("/draw/")({
	head: () => ({
		meta: [{ title: "幸运抽签" }, { name: "robots", content: "noindex, nofollow, noarchive" }],
	}),
	component: DrawIndexRoute,
});

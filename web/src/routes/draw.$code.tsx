import { LuckyDrawPage } from "@features/lucky-draw/ui/LuckyDrawPage";
import { createFileRoute } from "@tanstack/react-router";

function DrawPresetRoute() {
	const { code } = Route.useParams();
	return <LuckyDrawPage presetCode={code} />;
}

/**
 * `/draw/$code` — 短链抽签入口，按服务端短码加载跨设备完整配置，不暴露任何规则参数。
 */
export const Route = createFileRoute("/draw/$code")({
	head: () => ({
		meta: [{ title: "幸运抽签" }, { name: "robots", content: "noindex, nofollow, noarchive" }],
	}),
	component: DrawPresetRoute,
});

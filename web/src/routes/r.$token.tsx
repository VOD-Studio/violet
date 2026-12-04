import { SharedResumeView } from "@features/resume-viewer/ui/SharedResumeView";
import { createFileRoute } from "@tanstack/react-router";

function SharedResumeRoute() {
	const { token } = Route.useParams();
	return <SharedResumeView token={token} />;
}

/**
 * `/r/$token` — 简历私密短链访问页。
 *
 * 显式声明 `noindex, nofollow, noarchive`，防止搜索引擎抓取与缓存私密投递简历。
 */
export const Route = createFileRoute("/r/$token")({
	head: () => ({
		meta: [
			{ title: "私密简历分享" },
			{ name: "robots", content: "noindex, nofollow, noarchive" },
		],
	}),
	component: SharedResumeRoute,
});

import { requireLogin } from "@features/auth/lib/require-login";
import { BotLinkPage } from "@features/bot-link/ui/BotLinkPage";
import { LakePage } from "@shared/ui/lake-page";
import { createFileRoute } from "@tanstack/react-router";

/** 机器人在其他聊天平台上发来的绑定页，未登录时先登录再回到这里。 */
export const Route = createFileRoute("/link-account")({
	ssr: "data-only",
	validateSearch: (search: Record<string, unknown>): { channel?: string } =>
		typeof search.channel === "string" ? { channel: search.channel } : {},
	beforeLoad: requireLogin,
	head: () => ({ meta: [{ title: "绑定聊天平台" }, { name: "robots", content: "noindex" }] }),
	component: LinkAccountPage,
});

function LinkAccountPage() {
	const { channel } = Route.useSearch();
	return (
		<LakePage>
			<div className="mx-auto max-w-105 py-6">
				<BotLinkPage channel={channel} />
			</div>
		</LakePage>
	);
}

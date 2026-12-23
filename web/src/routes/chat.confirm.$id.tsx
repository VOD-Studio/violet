import { ConfirmationCard } from "@entities/mofubot/ui/ConfirmationCard";
import { isSessionActive } from "@shared/api/session";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { Button } from "@violet/ui";

/** /chat/confirm/$id - 从通知或其他站点打开确认链接时使用，聊天里直接显示同一张卡片。 */
function ConfirmPage() {
	const { id } = Route.useParams();
	return (
		<main className="mx-auto grid min-h-[60vh] max-w-sm place-content-center justify-items-center gap-4 px-4 py-20">
			<h1 className="text-lg font-semibold">确认代办</h1>
			<ConfirmationCard id={id} />
			<Button asChild variant="ghost" size="sm">
				<Link to="/chat">返回聊天</Link>
			</Button>
		</main>
	);
}

export const Route = createFileRoute("/chat/confirm/$id")({
	ssr: false,
	beforeLoad: ({ context, location }) => {
		if (!context.auth.isAuthenticated && !isSessionActive()) {
			throw redirect({ to: "/login", search: { redirect: location.href }, replace: true });
		}
	},
	head: () => ({ meta: [{ title: "确认代办" }, { name: "robots", content: "noindex" }] }),
	component: ConfirmPage,
});

import { requireLogin } from "@features/auth/lib/require-login";
import { ChatWorkspace } from "@features/chat/ui/ChatWorkspace";
import { createFileRoute } from "@tanstack/react-router";

/** /chat - 登录用户的私聊与私有房间工作区。 */
function ChatPage() {
	return <ChatWorkspace />;
}

export const Route = createFileRoute("/chat/")({
	ssr: "data-only",
	beforeLoad: requireLogin,
	component: ChatPage,
});

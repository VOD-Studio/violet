import { AdminAIPage } from "@features/admin-ai/ui/AdminAIPage";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/chat-bots")({
	component: () => <AdminAIPage tab="bots" />,
});

import { AdminAIPage } from "@features/admin-ai/ui/AdminAIPage";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/personas/")({
	component: () => <AdminAIPage tab="personas" />,
});

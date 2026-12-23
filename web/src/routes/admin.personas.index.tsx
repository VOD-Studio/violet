import { AdminPersonasPage } from "@features/admin-ai/ui/AdminPersonasPage";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/personas/")({
	component: AdminPersonasPage,
});

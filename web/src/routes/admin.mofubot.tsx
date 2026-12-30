import { MofuPage } from "@features/admin-chat/ui/MofuPage";
import { PermissionGuard } from "@features/auth/ui/PermissionGuard";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/mofubot")({
	component: () => (
		<PermissionGuard permission="settings:view">
			<MofuPage />
		</PermissionGuard>
	),
});

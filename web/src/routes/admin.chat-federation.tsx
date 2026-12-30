import { FederationPage } from "@features/admin-chat/ui/FederationPage";
import { PermissionGuard } from "@features/auth/ui/PermissionGuard";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/chat-federation")({
	component: () => (
		<PermissionGuard permission="chat:federation-view">
			<FederationPage />
		</PermissionGuard>
	),
});

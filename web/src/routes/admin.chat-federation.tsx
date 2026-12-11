import { FederationPeersPage } from "@features/admin-chat-federation/ui/FederationPeersPage";
import { PermissionGuard } from "@features/auth/ui/PermissionGuard";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/chat-federation")({
	component: () => (
		<PermissionGuard permission="chat:federation-view">
			<FederationPeersPage />
		</PermissionGuard>
	),
});

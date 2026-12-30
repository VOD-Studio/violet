import { ChannelsPage } from "@features/admin-chat/ui/ChannelsPage";
import { PermissionGuard } from "@features/auth/ui/PermissionGuard";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/chat-channels")({
	component: () => (
		<PermissionGuard permission="chat:channel-manage">
			<ChannelsPage />
		</PermissionGuard>
	),
});

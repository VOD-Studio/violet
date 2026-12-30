import { BadgesPage } from "@features/admin-chat/ui/BadgesPage";
import { PermissionGuard } from "@features/auth/ui/PermissionGuard";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/chat-badges")({
	validateSearch: ({ user }: Record<string, unknown>): { user?: string } =>
		typeof user === "string" && user ? { user } : {},
	component: AdminChatBadgesPage,
});

function AdminChatBadgesPage() {
	const { user } = Route.useSearch();
	const navigate = useNavigate();
	return (
		<PermissionGuard permission="chat:manage">
			<BadgesPage
				userID={user}
				onSelect={(id) =>
					void navigate({ to: Route.to, search: { user: id }, replace: true })
				}
			/>
		</PermissionGuard>
	);
}

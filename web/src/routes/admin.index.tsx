import { PageShell } from "@features/admin-layout/ui/PageShell";
import { OverviewBento } from "@features/admin-stats/ui/OverviewBento";
import { PublicationScheduleTile } from "@features/admin-stats/ui/PublicationScheduleTile";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/")({
	component: AdminIndex,
});

function AdminIndex() {
	const canViewPosts = useHasPermission("post:view");
	return (
		<PageShell title="概览">
			<div className="flex flex-col gap-4">
				<OverviewBento />
				{canViewPosts && <PublicationScheduleTile />}
			</div>
		</PageShell>
	);
}

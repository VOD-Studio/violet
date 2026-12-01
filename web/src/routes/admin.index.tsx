import { OverviewBento } from "@features/admin-stats/ui/OverviewBento";
import { useMe } from "@features/auth/api/queries";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/")({
	component: AdminIndex,
});

function AdminIndex() {
	const { data: user } = useMe();
	if (!user) return null;
	return <OverviewBento userId={user.id} permissions={user.permissions ?? []} />;
}

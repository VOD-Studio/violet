import { PageShell } from "@features/admin-layout/ui/PageShell";
import { AdminResumesPage } from "@features/admin-resumes/ui/AdminResumesPage";
import { createFileRoute } from "@tanstack/react-router";

function AdminResumesRoute() {
	return (
		<PageShell
			title="简历治理"
			description="配置站点 /resume 快捷入口与单用户份数上限，巡检并紧急下架全站公开主简历。"
		>
			<AdminResumesPage />
		</PageShell>
	);
}

export const Route = createFileRoute("/admin/resumes")({
	component: AdminResumesRoute,
});

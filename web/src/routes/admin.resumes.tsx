import { PageShell } from "@features/admin-layout/ui/PageShell";
import { AdminResumesPage } from "@features/admin-resumes/ui/AdminResumesPage";
import { createFileRoute } from "@tanstack/react-router";

function AdminResumesRoute() {
	return (
		<PageShell
			title="简历治理"
			description="配置站点 /resume 快捷入口绑定与单用户简历配额，巡检并治理公开主简历。"
		>
			<AdminResumesPage />
		</PageShell>
	);
}

export const Route = createFileRoute("/admin/resumes")({
	component: AdminResumesRoute,
});

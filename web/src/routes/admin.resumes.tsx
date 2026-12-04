import { PageShell } from "@features/admin-layout/ui/PageShell";
import { AdminResumesPage } from "@features/admin-resumes/ui/AdminResumesPage";
import { createFileRoute } from "@tanstack/react-router";

function AdminResumesRoute() {
	return (
		<PageShell
			title="简历"
			description="成员的公开主简历与私密链接、份数配额和 PDF 渲染服务。需要 resume:manage 权限。"
		>
			<AdminResumesPage />
		</PageShell>
	);
}

export const Route = createFileRoute("/admin/resumes")({
	component: AdminResumesRoute,
});

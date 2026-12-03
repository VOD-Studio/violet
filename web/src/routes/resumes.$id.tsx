import { requireLogin } from "@features/auth/lib/require-login";
import { ResumeEditorPage } from "@features/resume-editor/ui/ResumeEditorPage";
import { createFileRoute } from "@tanstack/react-router";

function ResumeEditRoute() {
	const { id } = Route.useParams();
	return <ResumeEditorPage resumeId={id} />;
}

/**
 * /resumes/$id - 分栏简历编辑器（需登录与 resume:self 权限）。
 */
export const Route = createFileRoute("/resumes/$id")({
	ssr: false,
	beforeLoad: requireLogin,
	head: () => ({ meta: [{ title: "编辑简历" }] }),
	component: ResumeEditRoute,
});

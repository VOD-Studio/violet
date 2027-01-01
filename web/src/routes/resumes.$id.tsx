import { requireLogin } from "@features/auth/lib/require-login";
import { ResumeEditorPage } from "@features/resume-editor/ui/ResumeEditorPage";
import { createFileRoute } from "@tanstack/react-router";

interface ResumeEditSearch {
	mode?: "edit" | "share";
}

function ResumeEditRoute() {
	const { id } = Route.useParams();
	const { mode } = Route.useSearch();
	return <ResumeEditorPage key={id} resumeId={id} initialMode={mode} />;
}

/**
 * /resumes/$id - 文档式简历编辑器（需登录与 resume:self 权限）。
 */
export const Route = createFileRoute("/resumes/$id")({
	ssr: "data-only",
	validateSearch: (search: Record<string, unknown>): ResumeEditSearch => ({
		mode: search.mode === "share" ? "share" : undefined,
	}),
	beforeLoad: requireLogin,
	head: () => ({ meta: [{ title: "编辑简历" }] }),
	component: ResumeEditRoute,
});

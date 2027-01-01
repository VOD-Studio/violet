import { requireLogin } from "@features/auth/lib/require-login";
import { ResumeStudioPage } from "@features/resume-studio/ui/ResumeStudioPage";
import { createFileRoute } from "@tanstack/react-router";

/**
 * /resumes - 个人简历工作区列表（需登录与 resume:self 权限）。
 */
export const Route = createFileRoute("/resumes/")({
	ssr: "data-only",
	beforeLoad: requireLogin,
	head: () => ({ meta: [{ title: "我的简历" }] }),
	component: ResumeStudioPage,
});

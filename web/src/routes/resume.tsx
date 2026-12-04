import { useSitePublicResume } from "@entities/resume/api/queries";
import { PublicResumeView } from "@features/resume-viewer/ui/PublicResumeView";
import { createFileRoute } from "@tanstack/react-router";

function SitePublicResumePage() {
	const query = useSitePublicResume();
	return (
		<PublicResumeView
			data={query.data}
			isLoading={query.isLoading}
			isError={query.isError}
			error={query.error}
			pdfEndpoint="/resume/pdf"
			emptyTitle="站点尚未公开默认简历"
			emptyDescription="站长暂未在后台绑定默认公开主简历。"
		/>
	);
}

/**
 * /resume - 站点默认公开主简历入口。
 */
export const Route = createFileRoute("/resume")({
	head: () => ({ meta: [{ title: "简历" }] }),
	component: SitePublicResumePage,
});

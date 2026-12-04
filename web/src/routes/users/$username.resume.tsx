import { useUserPublicResume } from "@entities/resume/api/queries";
import { PublicResumeView } from "@features/resume-viewer/ui/PublicResumeView";
import { createFileRoute } from "@tanstack/react-router";

function UserPublicResumePage() {
	const { username } = Route.useParams();
	const query = useUserPublicResume(username);
	return (
		<PublicResumeView
			data={query.data}
			isLoading={query.isLoading}
			isError={query.isError}
			error={query.error}
			pdfEndpoint={`/users/${encodeURIComponent(username)}/resume/pdf`}
			emptyTitle="该用户暂未公开简历"
			emptyDescription={`@${username} 尚未设置或发布公开主简历。`}
		/>
	);
}

/**
 * /users/$username/resume - 指定用户的公开主简历。
 */
export const Route = createFileRoute("/users/$username/resume")({
	head: ({ params }) => ({ meta: [{ title: `${params.username} 的简历` }] }),
	component: UserPublicResumePage,
});

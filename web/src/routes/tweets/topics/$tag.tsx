import TweetTimeline from "@features/tweets/ui/TweetTimeline";
import { LakeBack, LakeHead, LakePage } from "@shared/ui/lake-page";
import { createFileRoute } from "@tanstack/react-router";

function TopicTimelinePage() {
	const { tag } = Route.useParams();
	const { auth } = Route.useRouteContext();

	return (
		<LakePage>
			<LakeBack to="/tweets" label="全部推文" />
			<TweetTimeline
				tag={tag}
				isAuthenticated={auth.isAuthenticated}
				header={<LakeHead title={`#${tag}#`} detail="提到过这个话题的推文" />}
			/>
		</LakePage>
	);
}

export const Route = createFileRoute("/tweets/topics/$tag")({
	component: TopicTimelinePage,
	head: ({ params }) => ({
		meta: [
			{ title: `#${params.tag}# 话题 - 推文` },
			{ name: "description", content: `#${params.tag}# 话题下的推文动态` },
		],
	}),
});

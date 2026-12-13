import { useGitHubRepo } from "@entities/github/api/queries";
import { LinkPreviews } from "@entities/link-preview/ui/LinkPreviews";
import { getPublicSong } from "@entities/music/api/client";
import { musicKeys } from "@entities/music/api/keys";
import { useExternalTweet } from "@entities/tweet/api/external";
import { ExternalTweetCard } from "@entities/tweet/ui/ExternalTweetCard";
import { GitHubProjectReference } from "@shared/ui/article-embeds/GitHubProjectReference";
import { useQuery } from "@tanstack/react-query";
import { LinkCard } from "@violet/ui";
import { cn } from "cn";
import type { ReactNode } from "react";
import type { ChatLink } from "../lib/chat-links";
import type { MusicShare } from "../model/types";
import { ChatLinkContextMenu } from "./ChatLinkContextMenu";
import { MusicShareCard } from "./MusicShareCard";

const CARD_WIDTH_CLASS: Record<ChatLink["kind"], string> = {
	tweet: "w-112",
	github: "w-96",
	music: "w-70",
	web: "w-80",
};

function PreviewState({ link, pending }: { link: ChatLink; pending: boolean }) {
	return (
		<LinkCard
			href={link.href}
			title={pending ? new URL(link.href).hostname : "打开原链接"}
			description="暂时无法读取预览"
			loading={pending}
		/>
	);
}

function GitHubLinkCard({ link }: { link: Extract<ChatLink, { kind: "github" }> }) {
	const query = useGitHubRepo(link.repo);
	if (!query.data) return <PreviewState link={link} pending={query.isPending} />;
	return (
		<GitHubProjectReference
			config={{
				repo: link.repo,
				href: link.href,
				description: query.data.description,
				language: query.data.language,
				stars: query.data.stars,
				forks: query.data.forks,
			}}
		/>
	);
}

function TweetLinkCard({ link }: { link: Extract<ChatLink, { kind: "tweet" }> }) {
	const query = useExternalTweet(link.sourceID);
	if (!query.data) return <PreviewState link={link} pending={query.isPending} />;
	if (query.data.availability !== "available" || !query.data.snapshot) {
		return <PreviewState link={link} pending={false} />;
	}
	return <ExternalTweetCard tweet={query.data} />;
}

function MusicLinkCard({ link }: { link: Extract<ChatLink, { kind: "music" }> }) {
	const query = useQuery({
		queryKey: musicKeys.song(link.trackID),
		queryFn: ({ signal }) => getPublicSong(link.trackID, signal),
		retry: false,
		staleTime: 10 * 60_000,
	});
	if (!query.data) return <PreviewState link={link} pending={query.isPending} />;
	const song: MusicShare = {
		track_id: query.data.id,
		title: query.data.name,
		artists: (query.data.artists ?? []).map((artist) => artist.name).filter(Boolean),
		duration_ms: query.data.duration_ms ?? 0,
		cover_url: query.data.album?.cover_url ?? "",
	};
	return <MusicShareCard song={song} />;
}

export interface ChatLinkCardsProps {
	links: ChatLink[];
	/** 独立（无气泡）展示时决定靠左还是靠右对齐。 */
	mine?: boolean;
	/** 嵌在气泡内（文字与链接混发）时占满可用气泡宽度并与上方正文留距。 */
	inBubble?: boolean;
}

/** 三类链接共用加载与不可用形态，成功后保留各自已有卡片；每类卡片有明确基准宽度避免在 flex/fit 容器下被压窄。 */
export function ChatLinkCards({ links, mine = false, inBubble = false }: ChatLinkCardsProps) {
	if (!links.length) return null;
	return (
		<div
			data-chat-link-cards={inBubble ? "bubble" : "standalone"}
			className={cn(
				"flex min-w-0 max-w-full flex-col gap-2 text-card-foreground",
				inBubble ? "items-start not-first:mt-2" : mine ? "items-end" : "items-start",
			)}
		>
			{links.map((link) => {
				let card: ReactNode;
				if (link.kind === "github") {
					card = <GitHubLinkCard link={link} />;
				} else if (link.kind === "tweet") {
					card = <TweetLinkCard link={link} />;
				} else if (link.kind === "music") {
					card = <MusicLinkCard link={link} />;
				} else {
					card = <LinkPreviews urls={[link.href]} compact />;
				}
				return (
					<ChatLinkContextMenu key={link.key} href={link.href}>
						<div
							className={cn(
								"min-w-0 max-w-full *:my-0!",
								CARD_WIDTH_CLASS[link.kind],
							)}
							data-chat-link-kind={link.kind}
							data-chat-link-url={link.href}
						>
							{card}
						</div>
					</ChatLinkContextMenu>
				);
			})}
		</div>
	);
}

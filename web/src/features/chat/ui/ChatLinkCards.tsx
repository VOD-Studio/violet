import { useGitHubRepo } from "@entities/github/api/queries";
import { useLinkPreviews } from "@entities/link-preview/api/queries";
import { LinkPreviews } from "@entities/link-preview/ui/LinkPreviews";
import { ActionCard } from "@entities/mofubot/ui/ActionCard";
import { ConfirmationCard } from "@entities/mofubot/ui/ConfirmationCard";
import { getPublicSong } from "@entities/music/api/client";
import { musicKeys } from "@entities/music/api/keys";
import { useExternalTweet } from "@entities/tweet/api/external";
import { ExternalTweetCard } from "@entities/tweet/ui/ExternalTweetCard";
import { contentImageUrl } from "@shared/lib/image-url";
import { GitHubProjectReference } from "@shared/ui/article-embeds/GitHubProjectReference";
import { useQuery } from "@tanstack/react-query";
import { LinkCard } from "@violet/ui";
import { cn } from "cn";
import type { ReactNode } from "react";
import type { ChatLink } from "../lib/chat-links";
import type { MusicShare } from "../model/types";
import { BilibiliVideoCard } from "./BilibiliVideoCard";
import { ChatLinkContextMenu } from "./ChatLinkContextMenu";
import { MofuBotAppCard } from "./MofuBotAppCard";
import { MusicShareCard } from "./MusicShareCard";

const CARD_WIDTH_CLASS: Record<ChatLink["kind"], string> = {
	tweet: "w-112",
	github: "w-96",
	music: "w-80",
	bilibili: "w-96",
	zhihu: "w-80",
	confirmation: "w-80",
	"mofubot-action": "w-96",
	"mofubot-app": "w-80",
	web: "w-80",
};

function PreviewState({ link, pending }: { link: ChatLink; pending: boolean }) {
	if (pending) return <LinkCard href={link.href} title={new URL(link.href).hostname} loading />;
	// X 的可见性以原文接口为准；哈希路由去掉锚点后指向音乐首页，不能用来预览单曲。
	if (link.kind === "tweet") {
		return <LinkCard href={link.href} title={`X 推文 · ${link.sourceID}`} />;
	}
	if (link.kind === "music" && new URL(link.href).hash.startsWith("#/")) {
		return <LinkCard href={link.href} title={`网易云音乐单曲 · ${link.trackID}`} />;
	}
	return <LinkPreviews urls={[link.href]} compact />;
}

function ZhihuLinkCard({ link }: { link: Extract<ChatLink, { kind: "zhihu" }> }) {
	const [preview] = useLinkPreviews([link.key]);
	const card = preview?.card;
	const title = card?.title.trim().replace(/\s*[-–—]\s*知乎$/, "");
	const publicTitle =
		title && !/^(知乎|安全验证|登录|访问受限|Just a moment(?:…|\.{3})?)$/i.test(title)
			? title
			: undefined;
	return (
		<LinkCard
			href={link.href}
			siteName={publicTitle ? link.label : undefined}
			title={publicTitle ?? `${link.label} · ${link.id}`}
			description={publicTitle ? card?.description : undefined}
			imageSrc={
				publicTitle && card?.image_url
					? contentImageUrl(card.image_url, { width: 640 })
					: undefined
			}
			loading={!card && preview?.pending}
		/>
	);
}

function GitHubLinkCard({ link }: { link: Extract<ChatLink, { kind: "github" }> }) {
	const query = useGitHubRepo(link.repo);
	if (!query.data) return <PreviewState link={link} pending={query.isPending} />;
	return (
		<GitHubProjectReference
			compact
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

/** 优先展示专用卡片；每种卡片保留基准宽度，避免被短正文挤窄。 */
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
				} else if (link.kind === "bilibili") {
					card = <BilibiliVideoCard link={link} />;
				} else if (link.kind === "zhihu") {
					card = <ZhihuLinkCard link={link} />;
				} else if (link.kind === "confirmation") {
					card = <ConfirmationCard id={link.id} />;
				} else if (link.kind === "mofubot-action") {
					card = <ActionCard id={link.id} />;
				} else if (link.kind === "mofubot-app") {
					card = <MofuBotAppCard path={link.path} />;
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

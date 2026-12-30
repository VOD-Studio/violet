import { useGitHubRepo } from "@entities/github/api/queries";
import { useLinkPreviews } from "@entities/link-preview/api/queries";
import { getPublicSong } from "@entities/music/api/client";
import { musicKeys } from "@entities/music/api/keys";
import { useExternalTweet } from "@entities/tweet/api/external";
import { contentImageUrl } from "@shared/lib/image-url";
import { displayUrl } from "@shared/lib/linkify";
import { formatTime } from "@shared/ui/audio-preview/utils/format";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { type BilibiliVideo, useBilibiliVideo } from "../api/bilibili";
import type { ChatLink } from "../lib/chat-links";
import type { MusicShare } from "../model/types";
import { linkedVideo, videoDetails, videoTitle } from "./BilibiliVideoCard";

/** 一个链接在窄处要写的内容，资料没取到时只有标题。 */
export interface LinkSummaryData {
	title: string;
	/** 来源和补充信息，如「GitHub · 1.2k 星」。 */
	detail: string;
	image?: string;
	/** 以文字为主的内容，没有图时代替图。 */
	quote?: string;
	pending: boolean;
	song?: MusicShare;
	video?: BilibiliVideo;
}

type Render = (summary: LinkSummaryData) => ReactNode;
type Props<K extends ChatLink["kind"] = ChatLink["kind"]> = {
	link: Extract<ChatLink, { kind: K }>;
	children: Render;
};

const joined = (...parts: (string | null | undefined | false)[]) =>
	parts.filter(Boolean).join(" · ");
const hostname = (href: string) => new URL(href).hostname.replace(/^www\./, "");
const UNREAD = "预览没取到，点开看原网页";

function WebSummary({ link, children }: Props) {
	const [preview] = useLinkPreviews([link.kind === "zhihu" ? link.key : link.href]);
	const card = preview?.card;
	const pending = !card && Boolean(preview?.pending);
	const zhihu = link.kind === "zhihu";
	const title = card?.title.trim().replace(zhihu ? /\s*[-–—]\s*知乎$/ : /$^/, "");
	// 知乎没登录时拿到的是验证页的标题
	const usable =
		title && !(zhihu && /^(知乎|安全验证|登录|访问受限|Just a moment.*)$/i.test(title));
	if (!usable) {
		return children({
			title: zhihu ? `${link.label} · ${link.id}` : displayUrl(link.href),
			detail: zhihu ? hostname(link.href) : pending ? hostname(link.href) : UNREAD,
			pending,
		});
	}
	return children({
		title,
		detail: zhihu ? link.label : card?.site_name || hostname(link.href),
		image: card?.image_url ? contentImageUrl(card.image_url, { width: 640 }) : undefined,
		quote: card?.description,
		pending,
	});
}

function GitHubSummary({ link, children }: Props<"github">) {
	const { data, isPending } = useGitHubRepo(link.repo);
	return children({
		title: link.repo,
		detail: joined(
			"GitHub",
			data?.language,
			data && `${data.stars.toLocaleString("zh-CN")} 星`,
		),
		quote: data?.description,
		pending: isPending,
	});
}

function TweetSummary({ link, children }: Props<"tweet">) {
	const { data, isPending } = useExternalTweet(link.sourceID);
	const snapshot = data?.availability === "available" ? data.snapshot : undefined;
	if (!snapshot) {
		return children({
			title: `X 推文 · ${link.sourceID}`,
			detail: isPending ? "X" : UNREAD,
			pending: isPending,
		});
	}
	const media = snapshot.media?.[0];
	return children({
		title: snapshot.text.trim() || `${snapshot.author.name} 的推文`,
		detail: joined("X", snapshot.author.name),
		image: media?.thumbnail_url || media?.url,
		quote: snapshot.text.trim(),
		pending: false,
	});
}

function MusicSummary({ link, children }: Props<"music">) {
	const { data, isPending } = useQuery({
		queryKey: musicKeys.song(link.trackID),
		queryFn: ({ signal }) => getPublicSong(link.trackID, signal),
		retry: false,
		staleTime: 10 * 60_000,
	});
	if (!data) {
		return children({
			title: `网易云音乐单曲 · ${link.trackID}`,
			detail: isPending ? "网易云音乐" : UNREAD,
			pending: isPending,
		});
	}
	const song: MusicShare = {
		track_id: data.id,
		title: data.name,
		artists: (data.artists ?? []).map((artist) => artist.name).filter(Boolean),
		duration_ms: data.duration_ms ?? 0,
		cover_url: data.album?.cover_url ?? "",
	};
	return children({
		title: song.title,
		detail: joined(
			"音乐",
			song.artists.join(" / "),
			song.duration_ms > 0 && formatTime(song.duration_ms / 1000),
		),
		image: song.cover_url || undefined,
		pending: false,
		song,
	});
}

function BilibiliSummary({ link, children }: Props<"bilibili">) {
	const { data, isPending } = useBilibiliVideo(link.ref);
	const video = linkedVideo(link, data);
	if (!isPending && video.id.startsWith("b23.tv/")) {
		return children({ title: video.id, detail: "在 B 站打开分享", pending: false });
	}
	return children({
		title: videoTitle(video),
		detail: joined("哔哩哔哩", video.restricted ? "视频不可公开访问" : videoDetails(video)),
		image: video.image_url ? contentImageUrl(video.image_url, { width: 640 }) : undefined,
		pending: isPending,
		video: isPending || video.restricted ? undefined : video,
	});
}

/** 取一个链接的资料交给 `children` 排版；与完整卡片共用查询缓存。 */
export function LinkSummary({ link, children }: Props) {
	switch (link.kind) {
		case "github":
			return <GitHubSummary link={link}>{children}</GitHubSummary>;
		case "tweet":
			return <TweetSummary link={link}>{children}</TweetSummary>;
		case "music":
			return <MusicSummary link={link}>{children}</MusicSummary>;
		case "bilibili":
			return <BilibiliSummary link={link}>{children}</BilibiliSummary>;
		default:
			return <WebSummary link={link}>{children}</WebSummary>;
	}
}

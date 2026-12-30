import { contentImageUrl } from "@shared/lib/image-url";
import { formatTime } from "@shared/ui/video-preview/utils/format";
import {
	Button,
	Dialog,
	DialogBody,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
	iconProps,
	LinkCard,
} from "@violet/ui";
import { ExternalLink, Play, TvMinimalPlay } from "lucide-react";
import { type ReactElement, useRef, useState } from "react";
import { type BilibiliVideo, useBilibiliRelated, useBilibiliVideo } from "../api/bilibili";
import type { ChatLink } from "../lib/chat-links";

type VideoLink = Extract<ChatLink, { kind: "bilibili" }>;

function playerURL(video: BilibiliVideo) {
	const params = new URLSearchParams({ isOutside: "true", autoplay: "1" });
	if (video.id.startsWith("av")) params.set("aid", video.id.slice(2));
	else params.set("bvid", video.id);
	if (video.page) params.set("p", String(video.page));
	if (video.start) params.set("t", String(video.start));
	return `https://player.bilibili.com/player.html?${params}`;
}

export function videoTitle(video: BilibiliVideo) {
	return video.title || `B 站视频 · ${video.id}`;
}

export function videoDetails(video: BilibiliVideo) {
	return [
		video.owner,
		video.duration ? formatTime(video.duration) : null,
		video.page ? `第 ${video.page} P` : null,
	]
		.filter(Boolean)
		.join(" · ");
}

// 随 DialogContent 挂载，阅读消息不会加载第三方播放器，也不会请求相关推荐。
function Player({ original, href }: { original: BilibiliVideo; href: string }) {
	const [selected, setSelected] = useState<BilibiliVideo | null>(null);
	const current = selected ?? original;
	const related = useBilibiliRelated(current.id);
	const title = useRef<HTMLHeadingElement>(null);
	const open = (video: BilibiliVideo | null) => {
		setSelected(video);
		title.current?.focus();
	};
	return (
		<>
			<DialogHeader>
				<DialogTitle ref={title} tabIndex={-1} className="line-clamp-2 wrap-anywhere">
					{videoTitle(current)}
				</DialogTitle>
			</DialogHeader>
			<DialogBody key={current.id}>
				<iframe
					className="block aspect-video w-full rounded-xl border-0 bg-muted"
					title={`B 站播放器：${videoTitle(current)}`}
					src={playerURL(current)}
					referrerPolicy="strict-origin"
					allow="autoplay; fullscreen; picture-in-picture"
					allowFullScreen
				/>
				<div className="mt-3 flex flex-wrap items-center justify-between gap-2">
					<span className="text-sm text-muted-foreground">{videoDetails(current)}</span>
					<Button
						asChild
						size="sm"
						variant="secondary"
						rightIcon={<ExternalLink {...iconProps(14)} />}
					>
						<a
							href={selected ? `https://www.bilibili.com/video/${current.id}` : href}
							rel="noopener noreferrer"
							target="_blank"
						>
							在 B 站观看
						</a>
					</Button>
				</div>
				<p className="mt-1 text-xs text-muted-foreground">
					无法播放或需要登录、会员权限时，请在 B 站观看。
				</p>
				<div className="mt-5 flex items-center justify-between gap-2">
					<h3 className="text-sm font-semibold">相关推荐</h3>
					{selected && (
						<Button size="sm" variant="ghost" onClick={() => open(null)}>
							返回分享的视频
						</Button>
					)}
				</div>
				{related.isPending || !related.data?.length ? (
					<p role="status" className="py-3 text-sm text-muted-foreground">
						{related.isPending
							? "正在读取相关推荐…"
							: related.isError
								? "暂时无法读取相关推荐"
								: "暂无相关推荐"}
					</p>
				) : (
					<ul className="mt-1 space-y-1 p-1">
						{related.data.map((video) => (
							<li key={video.id}>
								<button
									className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
									type="button"
									onClick={() => open(video)}
								>
									<Play {...iconProps(16, "shrink-0 text-muted-foreground")} />
									<span className="min-w-0">
										<span className="line-clamp-2 text-sm font-medium wrap-anywhere">
											{video.title}
										</span>
										<span className="block truncate text-xs text-muted-foreground">
											{videoDetails(video)}
										</span>
									</span>
								</button>
							</li>
						))}
					</ul>
				)}
			</DialogBody>
		</>
	);
}

/** 点 `children` 打开官方播放器。 */
export function BilibiliPlayerDialog({
	video,
	href,
	children,
}: {
	video: BilibiliVideo;
	href: string;
	children: ReactElement;
}) {
	return (
		<Dialog>
			<DialogTrigger asChild>{children}</DialogTrigger>
			<DialogContent size="lg" aria-describedby={undefined}>
				<Player original={video} href={href} />
			</DialogContent>
		</Dialog>
	);
}

/** 视频资料加上链接里指定的分 P 和起播位置；没取到资料时只有编号。 */
export function linkedVideo(link: VideoLink, data?: BilibiliVideo): BilibiliVideo {
	return {
		id: link.ref,
		...data,
		page: link.page ?? data?.page,
		start: link.start ?? data?.start,
	};
}

/** 只把已解析的视频编号和播放位置交给官方播放器，原分享链接用于跳转和复制。 */
export function BilibiliVideoCard({ link }: { link: VideoLink }) {
	const query = useBilibiliVideo(link.ref);
	const [failedImage, setFailedImage] = useState<string>();
	if (query.isPending) return <LinkCard href={link.href} title="B 站视频" loading />;
	if (!query.data && link.ref.startsWith("b23.tv/")) {
		return <LinkCard href={link.href} title={link.ref} description="在 B 站打开分享" />;
	}
	const video = linkedVideo(link, query.data);
	if (video.restricted) {
		return (
			<LinkCard
				href={link.href}
				title={videoTitle(video)}
				description="视频不可公开访问，前往 B 站查看"
			/>
		);
	}
	return (
		<div className="rounded-xl border border-border bg-card text-card-foreground">
			<BilibiliPlayerDialog video={video} href={link.href}>
				<button
					type="button"
					aria-label={`播放 ${videoTitle(video)}`}
					className="group/video block w-full rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
				>
					{video.image_url && failedImage !== video.image_url && (
						<img
							alt=""
							className="aspect-video w-full rounded-t-xl object-cover"
							loading="lazy"
							src={contentImageUrl(video.image_url, { width: 640 })}
							onError={() => setFailedImage(video.image_url)}
						/>
					)}
					<span className="flex items-center gap-3 p-3">
						<span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground group-hover/video:bg-primary-hover">
							<Play {...iconProps(16)} />
						</span>
						<span className="min-w-0">
							<span className="line-clamp-2 text-sm font-semibold wrap-anywhere">
								{videoTitle(video)}
							</span>
							<span className="mt-0.5 block truncate text-xs text-muted-foreground">
								{videoDetails(video)}
							</span>
						</span>
					</span>
				</button>
			</BilibiliPlayerDialog>
			<a
				className="mx-3 mb-2 inline-flex items-center gap-1 rounded text-xs text-muted-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
				href={link.href}
				rel="noopener noreferrer"
				target="_blank"
			>
				<TvMinimalPlay {...iconProps(14)} /> 哔哩哔哩 <ExternalLink {...iconProps(12)} />
			</a>
		</div>
	);
}

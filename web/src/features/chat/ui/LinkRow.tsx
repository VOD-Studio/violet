import { Skeleton } from "@violet/ui";
import { cn } from "cn";
import { FolderGit2, Globe, type LucideIcon, MessageCircle, Music2, Play } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { ChatLink } from "../lib/chat-links";
import { ChatLinkContextMenu } from "./ChatLinkContextMenu";
import { LinkPlayButton } from "./LinkPlayButton";
import { LinkSummary } from "./LinkSummary";

/** 多个链接时的统一宽度，窄屏随气泡收窄。 */
export const LINK_WIDTH = "w-85 min-w-0 max-w-full";
/** 装链接行的底，深色气泡里也能看清。 */
export const LINK_SURFACE = "chat-lake-card overflow-hidden rounded-[14px]";

const ICONS: Partial<Record<ChatLink["kind"], LucideIcon>> = {
	github: FolderGit2,
	tweet: MessageCircle,
	music: Music2,
	bilibili: Play,
};

/** 链接的图，没有或加载失败时换成 `fallback`。 */
export function LinkImage({
	src,
	className,
	fallback,
}: {
	src?: string;
	className?: string;
	fallback: ReactNode;
}) {
	const [failed, setFailed] = useState<string>();
	if (!src || failed === src) return fallback;
	return (
		<img
			alt=""
			draggable={false}
			loading="lazy"
			src={src}
			onError={() => setFailed(src)}
			className={cn("object-cover", className)}
		/>
	);
}

/** 按来源显示的图标。 */
export function LinkIcon({ kind, className }: { kind: ChatLink["kind"]; className?: string }) {
	const Icon = ICONS[kind] ?? Globe;
	return (
		<span
			aria-hidden="true"
			className={cn("grid shrink-0 place-items-center bg-muted text-primary", className)}
		>
			<Icon className="size-1/2" />
		</span>
	);
}

/** 占一行的链接：图标、标题和来源，能播放的右边有播放键。 */
export function LinkRow({ link }: { link: ChatLink }) {
	return (
		<LinkSummary link={link}>
			{(summary) => (
				<ChatLinkContextMenu href={link.href}>
					<div
						data-chat-link-kind={link.kind}
						data-chat-link-url={link.href}
						className="flex items-center gap-1 pe-1.5"
					>
						<a
							href={link.href}
							target="_blank"
							rel="noopener noreferrer"
							aria-busy={summary.pending || undefined}
							className="flex min-h-15 min-w-0 flex-1 items-center gap-3 rounded-[14px] px-2.25 py-1.75 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
						>
							<LinkImage
								src={summary.image}
								className="size-11.5 shrink-0 rounded-[13px]"
								fallback={
									<LinkIcon
										kind={link.kind}
										className="size-11.5 rounded-[13px]"
									/>
								}
							/>
							<span className="min-w-0 flex-1">
								<span className="block truncate text-[15px] font-semibold">
									{summary.title}
								</span>
								{summary.pending ? (
									<Skeleton className="mt-1.5 h-3 w-2/5" />
								) : (
									<span className="block truncate text-[13px] text-muted-foreground">
										{summary.detail}
									</span>
								)}
							</span>
						</a>
						<LinkPlayButton
							summary={summary}
							href={link.href}
							className="size-10.5 shrink-0 text-primary"
						/>
					</div>
				</ChatLinkContextMenu>
			)}
		</LinkSummary>
	);
}

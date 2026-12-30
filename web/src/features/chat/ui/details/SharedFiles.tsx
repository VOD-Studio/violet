import { formatFileSize } from "@shared/ui/file-preview/utils/mime-utils";
import type { ReactNode } from "react";
import { useMessageSearch } from "../../api/message-tools";
import { type ChatLink, parseChatLinks } from "../../lib/chat-links";
import { formatRelativeTime } from "../../lib/conversation";
import type { ChatMessage } from "../../model/types";
import { FilePage } from "../FilePage";
import { LinkIcon, LinkImage } from "../LinkRow";
import { LinkSummary } from "../LinkSummary";
import { OlderButton } from "./OlderButton";

const ROW =
	"flex min-h-14.5 items-center gap-3 rounded-2xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
/** 要在对话里点的卡片，不是能存下来的链接。 */
const CARDS: ReadonlySet<ChatLink["kind"]> = new Set([
	"confirmation",
	"mofubot-action",
	"mofubot-app",
]);

/** 会话里发过的文件和链接，新的在前。 */
export function SharedFiles({ conversationID }: { conversationID: string }) {
	const found = useMessageSearch(conversationID, { kind: "file" });
	const rows = found.messages
		.filter((message) => !message.is_deleted)
		.flatMap((message): ReactNode[] => {
			if (message.type === "file") {
				return (message.media ?? []).map((media) => {
					const name = media.name || "未命名文件";
					return (
						<a
							key={`${message.id}:${media.id}`}
							href={media.url}
							download={name}
							aria-label={`下载 ${name}`}
							className={ROW}
						>
							<span className="grid w-10 shrink-0 place-items-center">
								<FilePage
									name={name}
									mimeType={media.mime_type}
									className="h-10 w-8"
								/>
							</span>
							<RowText
								title={name}
								detail={`${byline(message)}，${formatFileSize(media.size)}`}
							/>
						</a>
					);
				});
			}
			return linksOf(message).map((link) => (
				<LinkSummary key={`${message.id}:${link.key}`} link={link}>
					{(summary) => (
						<a
							href={link.href}
							target="_blank"
							rel="noopener noreferrer"
							className={ROW}
						>
							<LinkImage
								src={summary.image}
								className="size-10 shrink-0 rounded-xl"
								fallback={
									<LinkIcon kind={link.kind} className="size-10 rounded-xl" />
								}
							/>
							<RowText title={summary.title} detail={byline(message)} />
						</a>
					)}
				</LinkSummary>
			));
		});
	return (
		<>
			{rows}
			<OlderButton found={found} empty={rows.length === 0} emptyText="还没有文件和链接" />
		</>
	);
}

function linksOf(message: ChatMessage) {
	if (message.type === "system" || message.type === "music_share") return [];
	const { links } = parseChatLinks(message.content ?? "", message.sender.is_bot ? "bot" : "chat");
	return links.filter(({ kind }) => !CARDS.has(kind));
}

function byline({ sender, created_at }: ChatMessage) {
	return `${sender.display_name || sender.username}，${formatRelativeTime(created_at)}`;
}

function RowText({ title, detail }: { title: string; detail: string }) {
	return (
		<span className="min-w-0 flex-1 leading-snug">
			<span className="block truncate font-semibold">{title}</span>
			<span className="block truncate text-[13px] tabular-nums text-muted-foreground">
				{detail}
			</span>
		</span>
	);
}

/**
 * 「频道」页签：已加入的频道沿用会话行，其余公开频道列在「发现频道」里，点开先预览。
 */

import { Avatar, Empty, ListHighlight, ListHighlightItem, Skeleton } from "@violet/ui";
import { cn } from "cn";
import { Hash } from "lucide-react";
import { useChatChannels } from "../api/channels";
import type { ChatChannel, ChatConversation } from "../model/types";
import { ConversationRow } from "./ConversationIndex";

interface ChannelDirectoryProps {
	/** 已加入的频道会话。 */
	joined: ChatConversation[];
	currentUserID: string;
	selectedID: string | null;
	previewID: string | null;
	onSelect: (id: string) => void;
	onPreview: (id: string) => void;
}

export function ChannelDirectory({
	joined,
	currentUserID,
	selectedID,
	previewID,
	onSelect,
	onPreview,
}: ChannelDirectoryProps) {
	const channels = useChatChannels();
	const joinedIDs = new Set(joined.map((conversation) => conversation.id));
	// 会话列表只拉第一页，目录自己标了是否已加入；已加入但不在第一页的频道照样归到已加入，点开直接进会话。
	const joinedElsewhere = (channels.data ?? []).filter(
		(channel) => channel.joined && !joinedIDs.has(channel.id),
	);
	const discover = (channels.data ?? []).filter(
		(channel) => !channel.joined && !joinedIDs.has(channel.id),
	);
	const hasJoined = joined.length + joinedElsewhere.length > 0;

	return (
		<div className="space-y-4">
			{hasJoined && (
				<ListHighlight>
					<div className="space-y-0.5">
						{joined.map((conversation) => (
							<ConversationRow
								active={conversation.id === selectedID}
								conversation={conversation}
								currentUserID={currentUserID}
								key={conversation.id}
								onClick={() => onSelect(conversation.id)}
							/>
						))}
						{joinedElsewhere.map((channel) => (
							<ChannelRow
								key={channel.id}
								channel={channel}
								active={channel.id === selectedID}
								onClick={() => onSelect(channel.id)}
							/>
						))}
					</div>
				</ListHighlight>
			)}
			<section aria-label="发现频道">
				<p className="mb-2 px-2 text-xs text-muted-foreground">发现频道</p>
				{channels.isLoading ? (
					<Skeleton className="mx-2 h-16 rounded-xl" />
				) : channels.isError ? (
					<Empty variant="compact" title="频道目录加载失败" description="稍后再试。" />
				) : discover.length === 0 ? (
					<Empty
						variant="compact"
						title={hasJoined ? "公开频道都已加入" : "还没有公开频道"}
					/>
				) : (
					<ListHighlight>
						<div className="space-y-0.5">
							{discover.map((channel) => (
								<ChannelRow
									key={channel.id}
									channel={channel}
									active={channel.id === previewID}
									onClick={() => onPreview(channel.id)}
								/>
							))}
						</div>
					</ListHighlight>
				)}
			</section>
		</div>
	);
}

function ChannelRow({
	channel,
	active,
	onClick,
}: {
	channel: ChatChannel;
	active: boolean;
	onClick: () => void;
}) {
	return (
		<ListHighlightItem selected={active}>
			<button
				type="button"
				aria-current={active ? "true" : undefined}
				className={cn(
					"flex min-h-16 w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left",
					active ? "text-foreground" : "text-foreground/90 hover:text-foreground",
				)}
				onClick={onClick}
			>
				<Avatar size={40} icon={<Hash className="size-5" />} alt="" />
				<span className="min-w-0 flex-1">
					<span className="flex items-center justify-between gap-2">
						<strong className="truncate text-[15px] font-semibold">
							# {channel.title}
						</strong>
						<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
							{channel.archived_at ? "已归档" : `${channel.member_count} 人`}
						</span>
					</span>
					{channel.description && (
						<span className="mt-0.5 block truncate text-sm text-muted-foreground">
							{channel.description}
						</span>
					)}
				</span>
			</button>
		</ListHighlightItem>
	);
}

/**
 * 「频道」页签：已加入的频道沿用会话行，其余公开频道列在「还可以加入」里，点开先看看。
 */

import { Avatar, WaterButton, WaterRow } from "@violet/ui";
import { Hash } from "lucide-react";
import { useChatChannels } from "../api/channels";
import type { ChatChannel, ChatConversation } from "../model/types";
import { ConversationRow } from "./ConversationIndex";
import { ListBones, ListNote } from "./ListStates";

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
	// 目录和会话列表不是同时读取的；目录标了已加入、列表里还没有的频道也归到已加入，点开直接进会话。
	const joinedElsewhere = (channels.data ?? []).filter(
		(channel) => channel.joined && !joinedIDs.has(channel.id),
	);
	const discover = (channels.data ?? []).filter(
		(channel) => !channel.joined && !joinedIDs.has(channel.id),
	);
	const hasJoined = joined.length + joinedElsewhere.length > 0;

	return (
		<>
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
			{channels.isLoading ? (
				<ListBones count={3} />
			) : channels.isError ? (
				<section aria-label="还可以加入">
					<DirectoryHeading>还可以加入</DirectoryHeading>
					<ListNote
						title="频道没加载出来"
						action={
							<WaterButton
								size="sm"
								variant="soft"
								onClick={() => void channels.refetch()}
							>
								再试一次
							</WaterButton>
						}
					/>
				</section>
			) : discover.length > 0 ? (
				<section aria-label="还可以加入">
					<DirectoryHeading>还可以加入</DirectoryHeading>
					{discover.map((channel) => (
						<ChannelRow
							key={channel.id}
							channel={channel}
							active={channel.id === previewID}
							onClick={() => onPreview(channel.id)}
						/>
					))}
				</section>
			) : hasJoined ? (
				<p className="px-5.5 pt-4 pb-1 text-sm text-muted-foreground">公开频道都加入了</p>
			) : (
				<ListNote alone title="还没有公开频道" detail="站长建了频道会列在这里" />
			)}
		</>
	);
}

function DirectoryHeading({ children }: { children: string }) {
	return <h3 className="px-5.5 pt-4 pb-1 text-[15px] font-medium">{children}</h3>;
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
		<WaterRow
			aria-current={active ? "true" : undefined}
			className="h-19"
			onClick={onClick}
			leading={
				<Avatar size={48} className="size-12.5" icon={<Hash className="size-6" />} alt="" />
			}
			title={`#${channel.title}`}
			meta={channel.archived_at ? "已归档" : `${channel.member_count} 人`}
			detail={channel.description}
		/>
	);
}

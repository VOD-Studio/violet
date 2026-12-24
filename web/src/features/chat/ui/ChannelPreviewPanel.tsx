/**
 * 未加入频道的预览：频道资料与最近 30 条消息，只读；发言前需要加入。
 */

import { Avatar, Button, Empty, ScrollArea, Skeleton } from "@violet/ui";
import { ArrowLeft, Hash } from "lucide-react";
import { toast } from "sonner";
import { useChannelPreview, useChatChannels, useJoinChatChannel } from "../api/channels";
import { isSilentBotReply } from "../lib/bot-process";
import { formatRelativeTime, messagePreview } from "../lib/conversation";

interface ChannelPreviewPanelProps {
	channelID: string;
	onBack: () => void;
	/** 加入成功后切到该频道会话。 */
	onJoined: (conversationID: string) => void;
}

export function ChannelPreviewPanel({ channelID, onBack, onJoined }: ChannelPreviewPanelProps) {
	const channels = useChatChannels();
	const channel = channels.data?.find((item) => item.id === channelID);
	const preview = useChannelPreview(channelID);
	const join = useJoinChatChannel();
	// 预览按新的在前返回，阅读按时间顺序展示。
	const messages = (preview.data?.data ?? []).filter((m) => !isSilentBotReply(m)).reverse();

	const onJoin = () =>
		join.mutate(channelID, {
			onSuccess: (conversation) => onJoined(conversation.id),
			onError: (error) => toast.error("加入频道失败", { description: error.message }),
		});

	return (
		<div className="flex h-full min-h-0 flex-1 flex-col">
			<header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3">
				<Button
					iconOnly
					aria-label="返回会话列表"
					className="shrink-0 md:hidden"
					onClick={onBack}
					size="md"
					variant="ghost"
				>
					<ArrowLeft className="size-5" />
				</Button>
				<Avatar size={40} icon={<Hash className="size-5" />} alt="" />
				<div className="min-w-0 flex-1">
					<h2 className="truncate text-base font-semibold">
						# {channel?.title ?? "频道"}
					</h2>
					<p className="truncate text-xs text-muted-foreground">
						{channel ? `${channel.member_count} 人在场` : ""}
						{channel?.description ? ` · ${channel.description}` : ""}
					</p>
				</div>
			</header>
			<ScrollArea aria-label="频道最近的消息" className="min-h-0 flex-1">
				<div className="space-y-3 px-4 py-4">
					{preview.isLoading ? (
						<Skeleton className="h-24 rounded-xl" />
					) : preview.isError ? (
						<Empty
							variant="compact"
							title="频道消息加载失败"
							description="稍后再试。"
						/>
					) : messages.length === 0 ? (
						<Empty
							variant="compact"
							title="频道里还没有消息"
							description="加入后说第一句话吧。"
						/>
					) : (
						<ol className="space-y-3">
							{messages.map((message) =>
								message.type === "system" ? (
									<li
										key={message.id}
										className="text-center text-xs text-muted-foreground"
									>
										{message.content}
									</li>
								) : (
									<li key={message.id} className="text-sm">
										<span className="font-medium">
											{message.sender.display_name || message.sender.username}
										</span>
										<time className="ms-2 text-xs text-muted-foreground">
											{formatRelativeTime(message.created_at)}
										</time>
										<p className="wrap-anywhere text-foreground/90">
											{messagePreview(message)}
										</p>
									</li>
								),
							)}
						</ol>
					)}
				</div>
			</ScrollArea>
			<footer className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-4 py-3">
				<p className="text-sm text-muted-foreground">加入后才能发言，也能看更早的消息。</p>
				<Button variant="primary" loading={join.isPending} onClick={onJoin}>
					加入频道
				</Button>
			</footer>
		</div>
	);
}

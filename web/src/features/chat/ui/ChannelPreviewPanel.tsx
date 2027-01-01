/**
 * 未加入频道的预览：和真正的会话一个样子，只能看最近 30 条，说话前先加入。
 */

import { Avatar, ScrollArea, WaterButton } from "@violet/ui";
import { ChevronLeft, Hash } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { toast } from "sonner";
import { useChannelPreview, useChatChannels, useJoinChatChannel } from "../api/channels";
import { useEmojiEmoteMap } from "../hooks/use-emoji-emote-map";
import { isSilentBotReply } from "../lib/bot-process";
import type { ChatMessage } from "../model/types";
import { ChatAppearanceProvider } from "./appearance/ChatAppearanceProvider";
import { ChatMediaLightboxes, type ChatMediaLightboxesHandle } from "./ChatMediaLightboxes";
import { ComposerGate } from "./ComposerGate";
import { ConversationTimeline } from "./ConversationTimeline";
import { MessageEmpty, MessageSkeleton } from "./chat-states";
import { ListNote } from "./ListStates";
import { LAKE_TINT_ROOT } from "./lake/lake-tint";
import { MessageBubble } from "./MessageBubble";

interface ChannelPreviewPanelProps {
	channelID: string;
	currentUserID: string;
	onBack: () => void;
	/** 加入成功后切到该频道会话。 */
	onJoined: (conversationID: string) => void;
}

export function ChannelPreviewPanel({
	channelID,
	currentUserID,
	onBack,
	onJoined,
}: ChannelPreviewPanelProps) {
	const channels = useChatChannels();
	const channel = channels.data?.find((item) => item.id === channelID);
	const preview = useChannelPreview(channelID);
	const join = useJoinChatChannel();
	const emoteMap = useEmojiEmoteMap();
	const lightboxesRef = useRef<ChatMediaLightboxesHandle>(null);
	const listRef = useRef<HTMLDivElement>(null);
	const recent = preview.data?.data;
	const messages = useMemo(
		// 预览按新的在前返回，阅读按时间顺序展示
		() => (recent ?? []).filter((message) => !isSilentBotReply(message)).reverse(),
		[recent],
	);
	const senderIDs = useMemo(
		() => [...new Set(messages.map((message) => message.sender.id))],
		[messages],
	);
	const nodes = useRef(new Map<string, HTMLElement>());
	const registerNode = useCallback((id: string, node: HTMLElement | null) => {
		if (node) nodes.current.set(id, node);
		else nodes.current.delete(id);
	}, []);
	const jumpTo = useCallback((message: ChatMessage) => {
		const target = message.reply_to && nodes.current.get(message.reply_to.id);
		if (target) target.scrollIntoView({ block: "center", behavior: "smooth" });
		else toast.info("这条消息更早，加入后才能翻到");
	}, []);

	useLayoutEffect(() => {
		const list = listRef.current;
		if (list && messages.length > 0) list.scrollTop = list.scrollHeight;
	}, [messages]);

	const onJoin = () =>
		join.mutate(channelID, {
			onSuccess: (conversation) => onJoined(conversation.id),
			onError: (error) => toast.error("没加入成功，再试一次", { description: error.message }),
		});

	const archived = Boolean(channel?.archived_at);
	return (
		<ChatAppearanceProvider currentUserID={currentUserID} userIDs={senderIDs}>
			<div
				data-chat-panel=""
				className="relative flex h-full min-h-0 flex-1 flex-col [--chat-dock:5.5rem] [--chat-gutter:1rem] md:[--chat-gutter:1.5rem] xl:[--chat-gutter:2rem] 2xl:[--chat-gutter:3rem]"
			>
				<header className="relative mr-(--chat-side,0px) flex h-16 shrink-0 items-center gap-3 px-3 md:h-21 md:ps-7 md:pe-5">
					<WaterButton
						iconOnly
						aria-label="返回会话列表"
						className="-mr-2 md:hidden"
						onClick={onBack}
						variant="ghost"
					>
						<ChevronLeft className="size-6" />
					</WaterButton>
					<Avatar
						size={40}
						className="size-11"
						icon={<Hash className="size-5.5" />}
						alt=""
					/>
					<div className="min-w-0 flex-1">
						<h2 className="truncate text-lg leading-snug font-bold">
							#{channel?.title ?? "频道"}
						</h2>
						<p className="truncate text-sm text-muted-foreground">
							{[channel && `${channel.member_count} 人`, channel?.description]
								.filter(Boolean)
								.join("，")}
						</p>
					</div>
				</header>
				<ScrollArea
					ref={listRef}
					{...{ [LAKE_TINT_ROOT]: "" }}
					tabIndex={0}
					role="region"
					aria-label="频道最近的消息"
					className="min-h-0 flex-1 [--v-scroll-area-padding:1.25rem_calc(var(--chat-gutter)+var(--chat-side,0px))_0_var(--chat-gutter)] [--v-scroll-area-surface:transparent]"
					viewportClassName="flex flex-col justify-end-safe mask-t-from-[calc(100%-1.5rem)] mask-b-from-[calc(100%-5rem)] mask-b-to-[calc(100%-2rem)] md:mask-b-from-[calc(100%-6.25rem)] md:mask-b-to-[calc(100%-2.5rem)]"
				>
					<div
						data-chat-timeline=""
						className="mx-auto w-full max-w-205 shrink-0 pb-[calc(var(--chat-dock)+1rem)]"
					>
						{preview.isLoading ? (
							<MessageSkeleton />
						) : preview.isError ? (
							<ListNote
								title="消息没加载出来"
								detail="可能是网络不好"
								action={
									<WaterButton
										size="sm"
										variant="soft"
										onClick={() => void preview.refetch()}
									>
										再试一次
									</WaterButton>
								}
							/>
						) : messages.length === 0 ? (
							<MessageEmpty title="这里还没有消息" />
						) : (
							<ConversationTimeline
								messages={messages}
								currentUserID={currentUserID}
								registerNode={registerNode}
								renderMessage={(message, place) => (
									<MessageBubble
										message={message}
										currentUserID={currentUserID}
										conversationKind="channel"
										emoteMap={emoteMap}
										showSender={place.first}
										showSenderName
										lastInGroup={place.last}
										startsBlock={place.startsBlock}
										answersAbove={place.answersAbove}
										registerMessageNode={registerNode}
										readOnly
										animateIn={false}
										onImage={(media, trigger) =>
											lightboxesRef.current?.openImage(media, trigger)
										}
										onImages={(medias, index, trigger) =>
											lightboxesRef.current?.openImages(
												medias,
												index,
												trigger,
											)
										}
										onVideo={(media, snapshot) =>
											lightboxesRef.current?.openVideo(media, snapshot)
										}
										highlighted={false}
										onReplyTo={
											message.reply_to ? () => jumpTo(message) : undefined
										}
									/>
								)}
							/>
						)}
					</div>
				</ScrollArea>
				<ComposerGate
					icon={Hash}
					title={archived ? "这里归档了" : "先看看，想说话再加入"}
					detail={
						archived
							? "还能看最近的消息，不能再说话"
							: "现在只能看最近 30 条，加入后能翻更早的"
					}
					action={
						!archived && (
							<WaterButton loading={join.isPending} onClick={onJoin}>
								加入
							</WaterButton>
						)
					}
				/>
				<ChatMediaLightboxes ref={lightboxesRef} />
			</div>
		</ChatAppearanceProvider>
	);
}

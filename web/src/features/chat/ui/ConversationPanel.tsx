/**
 * 会话面板：消息流（滚动加载历史）、气泡、输入区与详情抽屉的编排。
 */

import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { ImagePreview, useImagePreview } from "@shared/ui/image-preview";
import { MediaViewer } from "@shared/ui/media-viewer";
import type { RichTextInputHandle } from "@shared/ui/rich-text-input/RichTextInput";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useChatMembers, useChatMessages, useDeleteChatMessage } from "../api/queries";
import { useChatDraftField } from "../hooks/use-chat-draft";
import { useEmojiEmoteMap } from "../hooks/use-emoji-emote-map";
import { useConversationScroll } from "../hooks/useConversationScroll";
import { panelAppearanceUserIDs } from "../lib/appearance-users";
import { conversationLabel, isGroupKind } from "../lib/conversation";
import { retryChatMessage, useChatOutbox } from "../model/chat-outbox";
import type { ChatConversation, ChatMedia, ChatMessage, ChatUser } from "../model/types";
import { ChatAppearanceProvider } from "./appearance/ChatAppearanceProvider";
import { useChatBackground } from "./appearance/useChatBackground";
import type { ChatMessageContentProps } from "./ChatMessageContent";
import { ConversationHeader } from "./ConversationHeader";
import { ConversationMessageSearch } from "./ConversationMessageSearch";
import { ConversationMessageViewport } from "./ConversationMessageViewport";
import { ConversationTimeline } from "./ConversationTimeline";
import { MessageBubble } from "./MessageBubble";
import { MessageComposer } from "./MessageComposer";
import { RoomDetails } from "./RoomDetails";

export interface ConversationPanelProps {
	/** 被外观编辑遮住时暂停已读推进。 */
	active?: boolean;
	/** 当前会话。 */
	conversation: ChatConversation;
	/** 当前用户 ID。 */
	currentUserID: string;
	/** 返回会话列表。 */
	onBack: () => void;
	onOpenConversation?: (id: string) => void;
	/** 是否显示成员详情。 */
	showDetails: boolean;
	/** 切换成员详情抽屉。 */
	onToggleDetails: () => void;
}

export function ConversationPanel({
	active = true,
	conversation,
	currentUserID,
	onBack,
	onOpenConversation,
	showDetails,
	onToggleDetails,
}: ConversationPanelProps) {
	const {
		data: messagePages,
		fetchNextPage,
		hasNextPage,
		isFetching: messagesFetching,
		isFetchingNextPage,
		isLoading: messagesLoading,
		isError: messagesFailed,
		refetch: reloadMessages,
	} = useChatMessages(conversation.id);
	const { data: memberData } = useChatMembers(conversation.id);
	const members = memberData ?? [];
	const canClosePoll =
		conversation.federation?.role === "owner" &&
		!conversation.federation.read_only &&
		members.some((member) => member.user.id === currentUserID && member.role === "owner");
	const canManage = useHasPermission("chat:manage");
	const deleteMessage = useDeleteChatMessage();
	const imagePreview = useImagePreview();
	const [videoPreview, setVideoPreview] = useState<{
		media: ChatMedia;
		trigger: HTMLElement | null;
	} | null>(null);
	const [previewNaturalSize, setPreviewNaturalSize] = useState<{ w: number; h: number } | null>(
		null,
	);
	const handleImage = useCallback<NonNullable<ChatMessageContentProps["onImage"]>>(
		(media, trigger) => {
			const image = trigger.querySelector("img");
			const isOriginal =
				image &&
				new URL(image.currentSrc || image.src, document.baseURI).href ===
					new URL(media.url, document.baseURI).href;
			const width = media.width ?? (isOriginal ? image.naturalWidth : 0);
			const height = media.height ?? (isOriginal ? image.naturalHeight : 0);
			setPreviewNaturalSize(width > 0 && height > 0 ? { w: width, h: height } : null);
			imagePreview.openPreview([media.url], 0, trigger, [media.thumbnail || media.url]);
		},
		[imagePreview.openPreview],
	);
	const handleImages = useCallback(
		(medias: readonly ChatMedia[], index: number, trigger: HTMLElement | null) => {
			const current = medias[index];
			if (!current) return;
			const image = trigger?.querySelector("img");
			const isOriginal =
				image &&
				new URL(image.currentSrc || image.src, document.baseURI).href ===
					new URL(current.url, document.baseURI).href;
			const width = current.width ?? (isOriginal ? image.naturalWidth : 0);
			const height = current.height ?? (isOriginal ? image.naturalHeight : 0);
			setPreviewNaturalSize(width > 0 && height > 0 ? { w: width, h: height } : null);
			imagePreview.openPreview(
				medias.map((item) => item.url),
				index,
				trigger ?? undefined,
				medias.map((item) => item.thumbnail || item.url),
			);
		},
		[imagePreview.openPreview],
	);
	const handleVideo = useCallback((media: ChatMedia, trigger: HTMLElement) => {
		setVideoPreview({ media, trigger });
	}, []);
	const [replyTarget, setReplyTarget] = useChatDraftField(conversation.id, "reply");
	const inputRef = useRef<RichTextInputHandle>(null);
	const headingRef = useRef<HTMLHeadingElement>(null);
	useLayoutEffect(() => {
		if (conversation.id) {
			headingRef.current?.focus({ preventScroll: true });
		}
	}, [conversation.id]);
	const handleMention = useCallback(
		(user: ChatUser) => {
			if (user.id === currentUserID) {
				return;
			}
			if (!inputRef.current?.appendMention(user.id)) {
				toast.info("该用户不在当前会话的提及候选中");
			}
		},
		[currentUserID],
	);

	const qc = useQueryClient();
	const outbox = useChatOutbox((state) => state.entries);
	const serverMessages = useMemo(
		() => messagePages?.pages.flatMap((page) => page.data).reverse() ?? [],
		[messagePages?.pages],
	);
	const outgoing = useMemo(
		() =>
			outbox.filter(
				(entry) =>
					entry.request.id === conversation.id &&
					entry.message.sender.id === currentUserID,
			),
		[outbox, conversation.id, currentUserID],
	);
	const messages = useMemo(() => {
		const confirmed = new Set(
			serverMessages.map((message) => message.client_message_id).filter(Boolean),
		);
		const local = outgoing.filter((entry) => !confirmed.has(entry.request.idempotencyKey));
		// 服务器按送达时间排序，正在发送的总在最后，送达时位置就不会变
		const waiting = local.filter(
			({ status }) => status === "uploading" || status === "sending",
		);
		return [
			...[
				...serverMessages,
				...local.filter((entry) => !waiting.includes(entry)).map((entry) => entry.message),
			].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()),
			...waiting.map((entry) => entry.message),
		];
	}, [serverMessages, outgoing]);
	const pendingByID = useMemo(
		() =>
			new Map(
				outgoing
					.filter((entry) => entry.status !== "sent")
					.map((entry) => [entry.message.id, entry]),
			),
		[outgoing],
	);
	const scroll = useConversationScroll({
		conversationID: conversation.id,
		currentUserID,
		messages,
		unreadCount: conversation.unread_count,
		unreadMentionCount: conversation.unread_mention_count,
		active,
		showDetails,
		hasNextPage,
		isFetchingNextPage,
		fetchNextPage,
	});
	const { messageRefs, highlightedID, setPendingFocusID, scrollToBottom, animateInIds } = scroll;

	const readOnly = Boolean(conversation.archived_at || conversation.federation?.read_only);
	const registerMessageNode = useCallback(
		(messageID: string, node: HTMLElement | null) => {
			messageRefs.current[messageID] = node;
		},
		[messageRefs],
	);
	const handleRetryMessage = useCallback(
		(clientMessageID: string) => {
			void retryChatMessage(qc, clientMessageID);
		},
		[qc],
	);
	const deleteMutateRef = useRef(deleteMessage.mutate);
	deleteMutateRef.current = deleteMessage.mutate;
	const handleDeleteMessage = useCallback(
		(messageID: string) => {
			deleteMutateRef.current({ conversationID: conversation.id, messageID });
		},
		[conversation.id],
	);
	const handleReplyMessage = useCallback(
		(target: ChatMessage) => {
			setReplyTarget(target);
		},
		[setReplyTarget],
	);
	const handleReplyToMessage = useCallback(
		(messageID: string) => {
			setPendingFocusID(messageID || null);
		},
		[setPendingFocusID],
	);
	const appearanceUserIDs = useMemo(
		() => panelAppearanceUserIDs(conversation, members, messages),
		[conversation, members, messages],
	);
	const emoteMap = useEmojiEmoteMap();
	const background = useChatBackground(currentUserID);
	const [searchOpen, setSearchOpen] = useState(false);

	const bubbleProps = (message: ChatMessage, isHead: boolean, lastInGroup = true) => {
		const sending = pendingByID.get(message.id);
		return {
			animateIn: animateInIds.has(message.id),
			conversationKind: conversation.kind,
			currentUserID,
			canClosePoll,
			emoteMap,
			highlighted: highlightedID === message.id,
			message,
			sending,
			onRetryMessage: sending ? handleRetryMessage : undefined,
			registerMessageNode,
			showSender: isHead,
			lastInGroup,
			showSenderName: isGroupKind(conversation.kind),
			onDeleteMessage: canManage && !sending ? handleDeleteMessage : undefined,
			onImage: handleImage,
			onImages: handleImages,
			onVideo: handleVideo,
			onMention: handleMention,
			// 归档频道与归档的联邦会话只读：不能回复，回应也不能增删。
			readOnly,
			onReplyMessage:
				!readOnly && message.type !== "system" && !message.is_deleted && !sending
					? handleReplyMessage
					: undefined,
			onReplyToMessage:
				message.reply_to && !message.reply_to.is_deleted ? handleReplyToMessage : undefined,
		};
	};

	return (
		<ChatAppearanceProvider currentUserID={currentUserID} userIDs={appearanceUserIDs}>
			<div className="relative flex h-full min-h-0 flex-1 flex-col [--chat-gutter:1rem] md:[--chat-gutter:1.5rem] xl:[--chat-gutter:2rem] 2xl:[--chat-gutter:3rem]">
				<ConversationHeader
					conversation={conversation}
					currentUserID={currentUserID}
					members={members}
					headingRef={headingRef}
					onBack={onBack}
					showDetails={showDetails}
					onToggleDetails={onToggleDetails}
					searchOpen={searchOpen}
					syncing={messagesFetching && !isFetchingNextPage}
					onToggleSearch={() => setSearchOpen((open) => !open)}
					searchContent={
						<ConversationMessageSearch
							active={searchOpen}
							messages={messages}
							hasNextPage={hasNextPage}
							loading={isFetchingNextPage}
							onLoadMore={() => void fetchNextPage()}
							onSelect={(id) => {
								setPendingFocusID(id);
								setSearchOpen(false);
							}}
							onClose={() => setSearchOpen(false)}
						/>
					}
				/>

				<div className="relative flex min-h-0 flex-1 overflow-hidden bg-card">
					<section className="flex min-h-0 min-w-0 flex-1 flex-col">
						<ConversationMessageViewport
							scroll={scroll}
							backgroundClassName={background}
							empty={messages.length === 0}
							loading={{
								pending: messagesLoading,
								failed: messagesFailed,
								reload: () => void reloadMessages(),
								hasNextPage,
								fetchingNext: isFetchingNextPage,
							}}
						>
							<ConversationTimeline
								messages={messages}
								currentUserID={currentUserID}
								unreadDividerAfterID={scroll.unreadDividerAfterID}
								renderMessage={(message, head, last) => (
									<MessageBubble {...bubbleProps(message, head, last)} />
								)}
							/>
						</ConversationMessageViewport>
						{conversation.federation?.read_only ? (
							<p
								role="status"
								className="flex min-h-15 shrink-0 items-center border-t border-border bg-card px-(--chat-gutter) py-3 text-sm text-muted-foreground md:min-h-19"
							>
								此联邦会话已归档，可以查看历史。
							</p>
						) : conversation.archived_at ? (
							<p
								role="status"
								className="flex min-h-15 shrink-0 items-center border-t border-border bg-card px-(--chat-gutter) py-3 text-sm text-muted-foreground md:min-h-19"
							>
								这个频道已归档，可以查看历史，不能再发言。
							</p>
						) : (
							<MessageComposer
								key={conversation.id}
								currentUser={
									members.find((member) => member.user.id === currentUserID)?.user
								}
								inputRef={inputRef}
								conversationTitle={conversationLabel(conversation, currentUserID)}
								conversationID={conversation.id}
								conversationKind={conversation.kind}
								currentUserID={currentUserID}
								onCancelReply={() => setReplyTarget(null)}
								onMessageSent={() => {
									setReplyTarget(null);
									scrollToBottom(true);
								}}
								replyTarget={replyTarget}
							/>
						)}
					</section>

					<RoomDetails
						open={showDetails}
						conversation={conversation}
						currentUserID={currentUserID}
						members={members}
						onClose={onToggleDetails}
						onOpenConversation={onOpenConversation}
					/>
				</div>
				<ImagePreview
					open={imagePreview.open}
					images={imagePreview.images}
					currentIndex={imagePreview.currentIndex}
					thumbnails={imagePreview.thumbnails}
					triggerElement={imagePreview.triggerElement}
					initialNaturalSize={previewNaturalSize}
					wheelAction="zoom"
					onClose={imagePreview.closePreview}
					onIndexChange={imagePreview.setCurrentIndex}
				/>
				<MediaViewer
					open={videoPreview !== null}
					onOpenChange={(open) => {
						if (!open) setVideoPreview(null);
					}}
					items={
						videoPreview
							? [
									{
										id: videoPreview.media.id,
										url: videoPreview.media.url,
										name: videoPreview.media.alt || "聊天视频",
										mimeType: videoPreview.media.mime_type || "video/mp4",
										size: videoPreview.media.size,
									},
								]
							: []
					}
					index={0}
					onIndexChange={() => {}}
					triggerElement={videoPreview?.trigger ?? null}
				/>
			</div>
		</ChatAppearanceProvider>
	);
}

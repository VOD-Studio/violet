/**
 * 会话面板：消息流（滚动加载历史）、气泡、输入区与详情抽屉的编排。
 */

import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { ImagePreview, useImagePreview } from "@shared/ui/image-preview";
import type { RichTextInputHandle } from "@shared/ui/rich-text-input/RichTextInput";
import { VideoLightbox, type VideoSnapshot } from "@shared/ui/video-preview";
import { useQueryClient } from "@tanstack/react-query";
import { Archive, VolumeX } from "lucide-react";
import {
	useCallback,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { chatKeys } from "../api/keys";
import { useChatMembers, useChatMessages, useDeleteChatMessage } from "../api/queries";
import { useChatDraftField } from "../hooks/use-chat-draft";
import { ChatMotionProvider, useTimelineMotion } from "../hooks/use-chat-motion";
import { useComposerDock } from "../hooks/use-composer-dock";
import { useEmojiEmoteMap } from "../hooks/use-emoji-emote-map";
import { useConversationScroll } from "../hooks/useConversationScroll";
import { panelAppearanceUserIDs } from "../lib/appearance-users";
import { conversationLabel, conversationTargetUser, isGroupKind } from "../lib/conversation";
import { mergeLiveReplies } from "../lib/live-messages";
import { useChatLiveReplies } from "../model/chat-live-replies";
import { retryChatMessage, useChatOutbox } from "../model/chat-outbox";
import type { ChatConversation, ChatMedia, ChatMessage, ChatUser } from "../model/types";
import { ChatAppearanceProvider } from "./appearance/ChatAppearanceProvider";
import { ChatAvatar } from "./ChatAvatar";
import type { ChatMessageContentProps } from "./ChatMessageContent";
import { ComposerGate, SilenceCountdown } from "./ComposerGate";
import { ConversationHeader } from "./ConversationHeader";
import { ConversationMessageSearch } from "./ConversationMessageSearch";
import { ConversationMessageViewport } from "./ConversationMessageViewport";
import { ConversationTimeline, type MessagePlace } from "./ConversationTimeline";
import { MessageBubble } from "./MessageBubble";
import { MessageComposer } from "./MessageComposer";
import { MessageReadersProvider } from "./MessageReaders";
import { RoomAvatar } from "./RoomAvatar";
import { RoomDetails } from "./RoomDetails";
import { isMemberSilenced } from "./UserSiteBadges";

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

interface ChatMediaLightboxesHandle {
	openImage: NonNullable<ChatMessageContentProps["onImage"]>;
	openImages: (medias: readonly ChatMedia[], index: number, trigger: HTMLElement | null) => void;
	openVideo: (media: ChatMedia, snapshot: VideoSnapshot) => void;
}

/** 独立隔离图片与视频灯箱状态，开关预览时不触发聊天消息列表重渲染。 */
function ChatMediaLightboxes({ ref }: { ref: React.Ref<ChatMediaLightboxesHandle> }) {
	const imagePreview = useImagePreview();
	const [videoPreview, setVideoPreview] = useState<{
		media: ChatMedia;
		snapshot: VideoSnapshot;
	} | null>(null);
	const [previewNaturalSize, setPreviewNaturalSize] = useState<{ w: number; h: number } | null>(
		null,
	);

	useImperativeHandle(
		ref,
		() => ({
			openImage(media, trigger) {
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
			openImages(medias, index, trigger) {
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
			openVideo(media, snapshot) {
				setVideoPreview({ media, snapshot });
			},
		}),
		[imagePreview.openPreview],
	);

	return (
		<>
			<ImagePreview
				open={imagePreview.open}
				images={imagePreview.images}
				currentIndex={imagePreview.currentIndex}
				thumbnails={imagePreview.thumbnails}
				triggerElement={imagePreview.triggerElement}
				initialNaturalSize={previewNaturalSize}
				wheelAction="zoom"
				defaultListVisible
				className="chat-lake"
				onClose={imagePreview.closePreview}
				onIndexChange={imagePreview.setCurrentIndex}
			/>
			<VideoLightbox
				video={
					videoPreview && {
						url: videoPreview.media.url,
						name: videoPreview.media.alt || "聊天视频",
						poster: videoPreview.media.thumbnail,
						width: videoPreview.media.width,
						height: videoPreview.media.height,
					}
				}
				snapshot={videoPreview?.snapshot}
				onClose={() => setVideoPreview(null)}
			/>
		</>
	);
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
	const lightboxesRef = useRef<ChatMediaLightboxesHandle>(null);
	const handleImage = useCallback<NonNullable<ChatMessageContentProps["onImage"]>>(
		(media, trigger) => {
			lightboxesRef.current?.openImage(media, trigger);
		},
		[],
	);
	const handleImages = useCallback(
		(medias: readonly ChatMedia[], index: number, trigger: HTMLElement | null) => {
			lightboxesRef.current?.openImages(medias, index, trigger);
		},
		[],
	);
	const handleVideo = useCallback((media: ChatMedia, snapshot: VideoSnapshot) => {
		lightboxesRef.current?.openVideo(media, snapshot);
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
	const liveReplies = useChatLiveReplies((state) => state.replies[conversation.id]);
	const messages = useMemo(() => {
		const { settled, live } = mergeLiveReplies(
			conversation.id,
			serverMessages,
			liveReplies,
			memberData ?? [],
		);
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
				...settled,
				...local.filter((entry) => !waiting.includes(entry)).map((entry) => entry.message),
			].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()),
			// 正式消息按写完的时间排序，写的时候就放在最后，到达时不会跳
			...live,
			...waiting.map((entry) => entry.message),
		];
	}, [serverMessages, outgoing, liveReplies, memberData, conversation.id]);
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
		historyLoaded: messagePages !== undefined,
		unreadCount: conversation.unread_count,
		unreadMentionCount: conversation.unread_mention_count,
		active,
		showDetails,
		hasNextPage,
		isFetchingNextPage,
		fetchNextPage,
	});
	const motion = useTimelineMotion(scroll.scrollContainerRef, [
		messages,
		scroll.unreadDividerAfterID,
	]);
	const { messageRefs, highlightedID, setPendingFocusID, scrollToBottom, animateInIds } = scroll;

	const readOnly = Boolean(conversation.archived_at || conversation.federation?.read_only);
	const currentMember = useMemo(
		() => members.find((member) => member.user.id === currentUserID),
		[members, currentUserID],
	);
	const memberRoleByID = useMemo(() => {
		const map = new Map<string, (typeof members)[number]["role"]>();
		for (const member of members) {
			map.set(member.user.id, member.role);
		}
		return map;
	}, [members]);
	const [silenceNow, setSilenceNow] = useState(() => Date.now());
	const silenced = isMemberSilenced(currentMember, silenceNow);
	useEffect(() => {
		if (!currentMember || currentMember.can_speak || !currentMember.silenced_until) {
			return;
		}
		const untilMs = Date.parse(currentMember.silenced_until);
		if (Number.isNaN(untilMs)) {
			return;
		}
		const remaining = untilMs - Date.now();
		if (remaining <= 0) {
			setSilenceNow(Date.now());
			return;
		}
		const timer = window.setTimeout(
			() => {
				setSilenceNow(Date.now());
				void qc.invalidateQueries({ queryKey: chatKeys.members(conversation.id) });
			},
			Math.min(remaining + 500, 2_147_483_647),
		);
		return () => window.clearTimeout(timer);
	}, [conversation.id, currentMember, qc]);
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
	const [dropTarget, setDropTarget] = useState<HTMLElement | null>(null);
	const dockRef = useComposerDock();
	const [searchOpen, setSearchOpen] = useState(false);

	const bubbleProps = (message: ChatMessage, place: MessagePlace) => {
		const sending = pendingByID.get(message.id);
		// 其他站点还没写完的回复不能操作
		const unfinished = message.id in (liveReplies ?? {});
		const interactionLocked = readOnly || silenced || unfinished;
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
			showSender: place.first,
			lastInGroup: place.last,
			startsBlock: place.startsBlock,
			showSenderName: isGroupKind(conversation.kind),
			senderRole:
				conversation.kind === "room" ? memberRoleByID.get(message.sender.id) : undefined,
			onDeleteMessage: canManage && !sending && !unfinished ? handleDeleteMessage : undefined,
			onImage: handleImage,
			onImages: handleImages,
			onVideo: handleVideo,
			onMention: handleMention,
			// 归档会话与被禁言期间只读：不能回复、编辑或增删回应。
			readOnly: interactionLocked,
			onReplyMessage:
				!interactionLocked && message.type !== "system" && !message.is_deleted && !sending
					? handleReplyMessage
					: undefined,
			onReplyToMessage:
				message.reply_to && !message.reply_to.is_deleted ? handleReplyToMessage : undefined,
		};
	};

	return (
		<ChatMotionProvider value={motion}>
			<ChatAppearanceProvider currentUserID={currentUserID} userIDs={appearanceUserIDs}>
				<div
					ref={setDropTarget}
					data-chat-panel=""
					className="relative flex h-full min-h-0 flex-1 flex-col [--chat-gutter:1rem] md:[--chat-gutter:1.5rem] xl:[--chat-gutter:2rem] 2xl:[--chat-gutter:3rem]"
				>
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
								messages={messages}
								hasNextPage={hasNextPage}
								loading={isFetchingNextPage}
								onLoadMore={() => void fetchNextPage()}
								onSelect={setPendingFocusID}
								onClose={() => setSearchOpen(false)}
							/>
						}
					/>

					<div className="relative flex min-h-0 flex-1 overflow-hidden">
						<section
							ref={dockRef}
							className="relative flex min-h-0 min-w-0 flex-1 flex-col [--chat-dock:5.5rem]"
						>
							<ConversationMessageViewport
								scroll={scroll}
								empty={messages.length === 0}
								emptyTitle={
									conversation.kind === "direct"
										? `和 ${conversationLabel(conversation, currentUserID)} 说点什么`
										: "这里还没有消息"
								}
								emptyAvatar={
									conversation.kind === "direct" ? (
										<ChatAvatar
											user={conversationTargetUser(
												conversation,
												currentUserID,
											)}
											className="size-18"
											linked={false}
										/>
									) : (
										conversation.kind === "room" && (
											<RoomAvatar members={members} size={72} />
										)
									)
								}
								loading={{
									pending: messagesLoading,
									failed: messagesFailed,
									reload: () => void reloadMessages(),
									hasNextPage,
									fetchingNext: isFetchingNextPage,
								}}
							>
								<MessageReadersProvider
									conversationID={conversation.id}
									currentUserID={currentUserID}
									messages={serverMessages}
								>
									<ConversationTimeline
										messages={messages}
										currentUserID={currentUserID}
										unreadDividerAfterID={scroll.unreadDividerAfterID}
										renderMessage={(message, place) => (
											<MessageBubble {...bubbleProps(message, place)} />
										)}
									/>
								</MessageReadersProvider>
							</ConversationMessageViewport>
							{conversation.federation?.read_only ? (
								<ComposerGate
									icon={Archive}
									title="此联邦会话已归档"
									detail="可以查看历史，不能再发言。"
								/>
							) : conversation.archived_at ? (
								<ComposerGate
									icon={Archive}
									title="这个频道已归档"
									detail="可以查看历史，不能再发言。"
								/>
							) : silenced ? (
								<ComposerGate
									icon={VolumeX}
									title="你已被禁言，暂时无法发言"
									detail={
										<>
											{currentMember?.silenced_until ? (
												<SilenceCountdown
													key={currentMember.silenced_until}
													until={currentMember.silenced_until}
												/>
											) : (
												"永久禁言"
											)}
											{currentMember?.silenced_reason &&
												` · 原因：${currentMember.silenced_reason}`}
										</>
									}
								/>
							) : (
								<MessageComposer
									key={conversation.id}
									currentUser={currentMember?.user}
									inputRef={inputRef}
									conversationTitle={conversationLabel(
										conversation,
										currentUserID,
									)}
									conversationID={conversation.id}
									conversationKind={conversation.kind}
									dropTarget={dropTarget}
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
							canManageChannel={canManage}
							onClose={onToggleDetails}
							onOpenConversation={onOpenConversation}
						/>
					</div>
					<ChatMediaLightboxes ref={lightboxesRef} />
				</div>
			</ChatAppearanceProvider>
		</ChatMotionProvider>
	);
}

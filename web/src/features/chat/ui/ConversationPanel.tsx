/**
 * 会话面板：消息流（滚动加载历史）、气泡、输入区与资料栏的编排。
 */

import { useHasPermission } from "@features/auth/hooks/usePermissions";
import type { PagedResponse } from "@shared/api/types";
import type { RichTextInputHandle } from "@shared/ui/rich-text-input/RichTextInput";
import type { VideoSnapshot } from "@shared/ui/video-preview";
import { type InfiniteData, useQueryClient } from "@tanstack/react-query";
import { Pin } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { chatKeys } from "../api/keys";
import { useCollectMessage } from "../api/message-tools";
import { useChatMembers, useChatMessages, useDeleteChatMessage } from "../api/queries";
import { useReportMessage } from "../api/room-management";
import { useAppendDraft, useChatDraftField } from "../hooks/use-chat-draft";
import { ChatMotionProvider, useTimelineMotion } from "../hooks/use-chat-motion";
import { useComposerDock } from "../hooks/use-composer-dock";
import { useConversationPins } from "../hooks/use-conversation-pins";
import { useEmojiEmoteMap } from "../hooks/use-emoji-emote-map";
import { useLatestLoaded } from "../hooks/use-latest-loaded";
import {
	type BotWorkPlace,
	type MessageActions,
	MessageActionsProvider,
	MessageAnswersProvider,
} from "../hooks/use-message-actions";
import { useMessageDissolve } from "../hooks/use-message-dissolve";
import { useSendAnswer } from "../hooks/use-send-answer";
import { useConversationScroll } from "../hooks/useConversationScroll";
import { panelAppearanceUserIDs } from "../lib/appearance-users";
import { canStartPoll, conversationLabel, isGroupKind } from "../lib/conversation";
import { mergeLiveReplies } from "../lib/live-messages";
import { canPinMessages } from "../lib/message-tools";
import { flyPin } from "../lib/pin-flight";
import { speakingBlock } from "../lib/speaking-block";
import { useChatLiveReplies } from "../model/chat-live-replies";
import { cancelChatMessage, retryChatMessage, useChatOutbox } from "../model/chat-outbox";
import { rememberRemoved } from "../model/removed-messages";
import type { ChatConversation, ChatMedia, ChatMessage, ChatUser } from "../model/types";
import { ChatAppearanceProvider } from "./appearance/ChatAppearanceProvider";
import { BlockedComposer } from "./BlockedComposer";
import { BotAvatarCard } from "./BotAvatarCard";
import { BotReader } from "./BotReader";
import { BotWorkPanel } from "./BotWorkPanel";
import { ChatMediaLightboxes, type ChatMediaLightboxesHandle } from "./ChatMediaLightboxes";
import type { ChatMessageContentProps } from "./ChatMessageContent";
import { ConversationAvatar } from "./ConversationAvatar";
import { ConversationHeader } from "./ConversationHeader";
import { ConversationMessageSearch } from "./ConversationMessageSearch";
import { ConversationMessageViewport } from "./ConversationMessageViewport";
import { ConversationTimeline, type MessagePlace } from "./ConversationTimeline";
import { DetailsPanel } from "./details/DetailsPanel";
import { MessageBubble } from "./MessageBubble";
import { MessageComposer } from "./MessageComposer";
import { MessageReadersProvider } from "./MessageReaders";
import { ForwardDialog, type ForwardDialogProps } from "./tools/ForwardDialog";
import { PinnedBar } from "./tools/PinnedBar";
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
	/** 资料栏开着。 */
	showDetails: boolean;
	/** 打开或收起资料。 */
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
	const [chosenReply, setReplyTarget] = useChatDraftField(conversation.id, "reply");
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

	// 手机上资料占满整屏，先收起来才看得见输入框
	const handleMentionFromCard = (user: ChatUser) => {
		if (window.matchMedia("(max-width: 767px)").matches) onToggleDetails();
		handleMention(user);
	};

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
	const latestMessages = useMemo(() => {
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
	const messageNodes = useRef<Record<string, HTMLElement | null>>({});
	const messages = useMessageDissolve(latestMessages, (id) => messageNodes.current[id]);
	// 正在回复的消息被撤回后不能再引用
	const replyTarget = useMemo(
		() =>
			messages.some(({ id, is_deleted }) => is_deleted && id === chosenReply?.id)
				? null
				: chosenReply,
		[messages, chosenReply],
	);
	const messageOfMedia = useCallback(
		(url: string) => {
			const has = (message: ChatMessage) => message.media?.some((media) => media.url === url);
			// 资料栏的图片合集里有没翻到的消息
			const collected = qc.getQueryData<InfiniteData<PagedResponse<ChatMessage>>>(
				chatKeys.collections(conversation.id, "media"),
			);
			return (
				serverMessages.find(has) ?? collected?.pages.flatMap(({ data }) => data).find(has)
			);
		},
		[serverMessages, conversation.id, qc],
	);
	const nodeOf = useCallback((id: string) => messageNodes.current[id], []);
	const pendingByID = useMemo(
		() =>
			new Map(
				outgoing
					.filter((entry) => entry.status !== "sent")
					.map((entry) => [entry.message.id, entry]),
			),
		[outgoing],
	);
	const latestLoaded = useLatestLoaded({
		conversation,
		messages: serverMessages,
		loaded: messagePages !== undefined,
		fetching: messagesFetching,
		refetch: reloadMessages,
	});
	const scroll = useConversationScroll({
		conversationID: conversation.id,
		currentUserID,
		messages,
		historyLoaded: messagePages !== undefined,
		latestLoaded,
		unreadCount: conversation.unread_count,
		unreadMentionCount: conversation.unread_mention_count,
		// 被移出后读到哪儿不再有人记
		active: active && !conversation.removed,
		showDetails,
		hasNextPage,
		isFetchingNextPage,
		fetchNextPage,
	});
	const motion = useTimelineMotion(scroll.scrollContainerRef, [
		messages,
		scroll.unreadDividerAfterID,
	]);
	const {
		messageRefs,
		highlightedID,
		jumpTo,
		scrollToBottom,
		animateInIds,
		holdMessage,
		makeRoom,
	} = scroll;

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
				toast.success("可以说话了");
				void qc.invalidateQueries({ queryKey: chatKeys.members(conversation.id) });
			},
			Math.min(remaining + 500, 2_147_483_647),
		);
		return () => window.clearTimeout(timer);
	}, [conversation.id, currentMember, qc]);
	const block = speakingBlock(conversation, currentMember, silenced);
	const readOnly = block === "archived" || block === "removed";
	const slowSeconds =
		currentMember?.role === "member" ? (conversation.slow_mode_seconds ?? 0) : 0;
	const slowMode = useMemo(() => {
		if (!slowSeconds) return undefined;
		const last = [...latestMessages]
			.reverse()
			.find(
				({ id, sender, type }) =>
					sender.id === currentUserID &&
					type !== "system" &&
					pendingByID.get(id)?.status !== "failed",
			);
		return { until: last ? Date.parse(last.created_at) + slowSeconds * 1000 : 0 };
	}, [slowSeconds, latestMessages, currentUserID, pendingByID]);
	const registerMessageNode = useCallback(
		(messageID: string, node: HTMLElement | null) => {
			messageRefs.current[messageID] = node;
			messageNodes.current[messageID] = node;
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
	const handleRemoveMessage = useCallback(
		(message: ChatMessage) => {
			const recall = message.sender.id === currentUserID;
			const text = message.type === "text" ? (message.content ?? "") : "";
			rememberRemoved(message.id, recall ? text : "");
			deleteMutateRef.current({
				conversationID: conversation.id,
				messageID: message.id,
				recall,
			});
		},
		[conversation.id, currentUserID],
	);
	const [forwarding, setForwarding] = useState<Pick<
		ForwardDialogProps,
		"message" | "beside"
	> | null>(null);
	const collect = useCollectMessage().mutate;
	const report = useReportMessage().mutate;
	const reportable = isGroupKind(conversation.kind) && !conversation.removed;
	const keepers = conversation.kind === "channel" ? "站长" : "房主和房管";
	const saved = conversation.kind === "saved";
	const panelRef = useRef<HTMLDivElement | null>(null);
	const flyingPin = useRef<HTMLSpanElement>(null);
	const flyToBar = useCallback((message: ChatMessage, onLand: () => void) => {
		const node = messageNodes.current[message.id];
		const bubble = node?.querySelector("[data-chat-message-body]") ?? node;
		const bar =
			panelRef.current?.querySelector("[data-pin-target]") ??
			panelRef.current?.querySelector("header [data-pin-fallback]");
		flyPin(
			flyingPin.current,
			bubble?.getBoundingClientRect(),
			bar?.getBoundingClientRect(),
			onLand,
		);
	}, []);
	// 跨站的群由持有站点的群主结束，本站的归管群的人
	const canManageMessages = canPinMessages(conversation, currentMember?.role, canManage);
	const canClosePoll = conversation.federation?.federated
		? canManageMessages &&
			conversation.federation.role === "owner" &&
			currentMember?.role === "owner"
		: canManageMessages;
	const {
		pins,
		pinnedIDs,
		toggle: togglePin,
		unpin,
	} = useConversationPins({
		conversation,
		canPin: canManageMessages,
		fly: flyToBar,
	});
	const [work, setWork] = useState<{
		messageID: string;
		at?: BotWorkPlace;
		/** 接着读正文，不是看过程。 */
		reading?: boolean;
	} | null>(null);
	const workMessage = work && messages.find(({ id }) => id === work.messageID);
	const sendAnswer = useSendAnswer(conversation.id, currentMember?.user);
	const answer = block ? undefined : sendAnswer;
	const answers = useMemo(
		() =>
			new Map(
				messages.flatMap(({ reply_to, sender, content }) =>
					reply_to && sender.id === currentUserID && content
						? [[reply_to.id, content] as const]
						: [],
				),
			),
		[messages, currentUserID],
	);
	const loaded = useRef({ messages, members });
	loaded.current = { messages, members };
	const actions = useMemo<MessageActions>(
		() => ({
			findMessage: (id) => loaded.current.messages.find((item) => item.id === id),
			memberOf: (id) => loaded.current.members.find(({ user }) => user.id === id),
			forward: (message, beside) => setForwarding({ message, beside }),
			collect: saved ? undefined : (message) => collect(message),
			togglePin,
			pinnedIDs,
			answer,
			report: !reportable
				? undefined
				: (message, reason) =>
						report(
							{ message, reason },
							{ onSuccess: () => toast.success(`已经交给${keepers}看`) },
						),
			canStopAny: canManageMessages && conversation.kind !== "direct",
			openWork: (message, at) => setWork({ messageID: message.id, at }),
			openReader: (message) => setWork({ messageID: message.id, reading: true }),
			hold: holdMessage,
			makeRoom,
		}),
		[
			saved,
			collect,
			togglePin,
			pinnedIDs,
			answer,
			canManageMessages,
			conversation.kind,
			reportable,
			report,
			keepers,
			holdMessage,
			makeRoom,
		],
	);
	const appendDraft = useAppendDraft(conversation.id);
	const [drafted, setDrafted] = useState(0);
	const handleReedit = useCallback(
		(text: string) => {
			appendDraft(text);
			setDrafted((count) => count + 1);
		},
		[appendDraft],
	);
	useEffect(() => {
		if (drafted > 0) inputRef.current?.focus();
	}, [drafted]);
	const handleReplyMessage = useCallback(
		(target: ChatMessage) => {
			setReplyTarget(target);
		},
		[setReplyTarget],
	);
	const handleReplyToMessage = useCallback(
		(messageID: string) => {
			if (messageID) jumpTo(messageID);
		},
		[jumpTo],
	);
	const appearanceUserIDs = useMemo(
		() => panelAppearanceUserIDs(conversation, members, messages),
		[conversation, members, messages],
	);
	const emoteMap = useEmojiEmoteMap();
	const [dropTarget, setDropTarget] = useState<HTMLElement | null>(null);
	const attachPanel = useCallback((node: HTMLDivElement | null) => {
		panelRef.current = node;
		setDropTarget(node);
	}, []);
	const dock = useComposerDock();
	const [searchOpen, setSearchOpen] = useState(false);

	const bubbleProps = (message: ChatMessage, place: MessagePlace) => {
		const sending = pendingByID.get(message.id);
		const unfinished = message.id in (liveReplies ?? {});
		const mine = message.sender.id === currentUserID;
		const interactionLocked = block !== undefined || unfinished;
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
			onCancelMessage: sending ? cancelChatMessage : undefined,
			registerMessageNode,
			showSender: place.first,
			lastInGroup: place.last,
			startsBlock: place.startsBlock,
			answersAbove: place.answersAbove,
			showSenderName: isGroupKind(conversation.kind),
			senderRole:
				conversation.kind === "room" ? memberRoleByID.get(message.sender.id) : undefined,
			onRemove:
				(canManage || (mine && !readOnly)) && !sending && !unfinished
					? handleRemoveMessage
					: undefined,
			onImage: handleImage,
			onImages: handleImages,
			onVideo: handleVideo,
			onMention: handleMention,
			// 不能说话时只读：不能回复、编辑或增删回应。
			readOnly: interactionLocked,
			onReplyMessage: !interactionLocked && !sending ? handleReplyMessage : undefined,
			onReplyToMessage:
				message.reply_to && !message.reply_to.is_deleted ? handleReplyToMessage : undefined,
		};
	};

	return (
		<ChatMotionProvider value={motion}>
			<MessageActionsProvider value={actions}>
				<ChatAppearanceProvider currentUserID={currentUserID} userIDs={appearanceUserIDs}>
					<div
						ref={attachPanel}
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
							pinned={
								<PinnedBar
									key={conversation.id}
									pins={pins}
									scrollRef={scroll.scrollContainerRef}
									nodeOf={nodeOf}
									onJump={scroll.jumpTo}
									onUnpin={unpin}
								/>
							}
							searchOpen={searchOpen}
							syncing={messagesFetching && !isFetchingNextPage}
							onToggleSearch={() => setSearchOpen((open) => !open)}
							searchContent={
								<ConversationMessageSearch
									conversationID={conversation.id}
									loadedCount={messages.length}
									onSelect={scroll.jumpTo}
									onClose={() => setSearchOpen(false)}
								/>
							}
						/>

						<div className="relative flex min-h-0 flex-1 overflow-hidden">
							<section
								ref={dock.ref}
								style={dock.style}
								className="relative flex min-h-0 min-w-0 flex-1 flex-col"
							>
								<ConversationMessageViewport
									scroll={scroll}
									empty={messages.length === 0}
									emptyTitle={
										conversation.kind === "saved"
											? "收藏的消息和写给自己的便签都在这里"
											: conversation.kind === "direct"
												? `和 ${conversationLabel(conversation, currentUserID)} 说点什么`
												: "这里还没有消息"
									}
									emptyAvatar={
										conversation.kind !== "channel" && (
											<ConversationAvatar
												conversation={conversation}
												currentUserID={currentUserID}
												members={members}
												size={72}
											/>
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
										<MessageAnswersProvider value={answers}>
											<ConversationTimeline
												messages={messages}
												currentUserID={currentUserID}
												unreadDividerAfterID={scroll.unreadDividerAfterID}
												registerNode={registerMessageNode}
												onReedit={block ? undefined : handleReedit}
												renderAvatar={(user, className) => {
													const member =
														user.is_bot &&
														members.find(
															(item) => item.user.id === user.id,
														);
													return (
														member && (
															<BotAvatarCard
																member={member}
																conversation={conversation}
																me={currentMember}
																canManageChannel={canManage}
																className={className}
																onOpenConversation={
																	onOpenConversation
																}
																onMention={
																	block
																		? undefined
																		: handleMention
																}
															/>
														)
													);
												}}
												renderMessage={(message, place) => (
													<MessageBubble
														{...bubbleProps(message, place)}
													/>
												)}
											/>
										</MessageAnswersProvider>
									</MessageReadersProvider>
								</ConversationMessageViewport>
								{block ? (
									<BlockedComposer
										block={block}
										conversation={conversation}
										me={currentMember}
										onOpenConversation={onOpenConversation}
										onDismissed={onBack}
									/>
								) : (
									<MessageComposer
										key={`${conversation.id}:${drafted}`}
										currentUser={currentMember?.user}
										inputRef={inputRef}
										conversationTitle={conversationLabel(
											conversation,
											currentUserID,
										)}
										conversationID={conversation.id}
										conversationKind={conversation.kind}
										canPoll={canStartPoll(conversation)}
										dropTarget={dropTarget}
										currentUserID={currentUserID}
										onCancelReply={() => setReplyTarget(null)}
										onMessageSent={() => {
											setReplyTarget(null);
											scrollToBottom(true);
										}}
										replyTarget={replyTarget}
										slowMode={slowMode}
									/>
								)}
							</section>
						</div>
						<AnimatePresence>
							{showDetails && (
								<DetailsPanel
									conversation={conversation}
									currentUserID={currentUserID}
									members={members}
									canManageChannel={canManage}
									onClose={onToggleDetails}
									onOpenConversation={onOpenConversation}
									onMention={block ? undefined : handleMentionFromCard}
									onImages={handleImages}
									onVideo={handleVideo}
								/>
							)}
						</AnimatePresence>
						<AnimatePresence>
							{work?.reading && workMessage && (
								<BotReader
									key={`read:${work.messageID}`}
									message={workMessage}
									viewerID={currentUserID}
									emoteMap={emoteMap}
									onImage={handleImage}
									onClose={() => setWork(null)}
								/>
							)}
							{work && !work.reading && workMessage && (
								<BotWorkPanel
									key={work.messageID}
									message={workMessage}
									at={work.at}
									onClose={() => setWork(null)}
								/>
							)}
						</AnimatePresence>
						<span
							ref={flyingPin}
							hidden
							aria-hidden="true"
							className="pointer-events-none absolute top-0 left-0 z-40 text-primary"
						>
							<Pin className="size-5" />
						</span>
						<ChatMediaLightboxes ref={lightboxesRef} messageOf={messageOfMedia} />
						{forwarding && (
							<ForwardDialog
								{...forwarding}
								currentUserID={currentUserID}
								onClose={() => setForwarding(null)}
							/>
						)}
					</div>
				</ChatAppearanceProvider>
			</MessageActionsProvider>
		</ChatMotionProvider>
	);
}

import type { CommentEmoteRef } from "@entities/comment/model/types";
import type { VideoSnapshot } from "@shared/ui/video-preview";
import { iconProps, Tag } from "@violet/ui";
import { cn } from "cn";
import { TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import {
	type MouseEvent,
	memo,
	type PointerEvent,
	type TouchEvent,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useMessageDissolve } from "../hooks/use-message-dissolve";
import { useChatAppearance } from "../hooks/useChatAppearance";
import { parseChatLinks } from "../lib/chat-links";
import { resolveStandaloneChatMedia } from "../lib/chat-media-layout";
import { imageBubbleContent, isGroupKind } from "../lib/conversation";
import { senderNameColor } from "../lib/sender-name-color";
import type { OutgoingMessage } from "../model/chat-outbox";
import { holdSentPreviews, withSentPreviews } from "../model/sent-previews";
import type {
	ChatMedia,
	ChatMessage,
	ChatUser,
	ConversationKind,
	MemberRole,
} from "../model/types";
import { AppearanceBadgeStrip } from "./appearance/AppearanceBadgeStrip";
import { BotReplyMessage } from "./BotReplyMessage";
import { BubbleShell, BubbleTimestamp } from "./bubble-shell";
import { ChatLinkCards } from "./ChatLinkCards";
import { ChatMessageContent, type ChatMessageContentProps } from "./ChatMessageContent";
import { ChatStandaloneMedia } from "./ChatStandaloneMedia";
import { ChatVoice } from "./ChatVoice";
import { FederationCard } from "./FederationCard";
import { FederationPollCard } from "./FederationPoll";
import { MessageActions } from "./MessageActions";
import { MessageDeliveryStatus } from "./MessageDeliveryStatus";
import { MessageEditComposer } from "./MessageEditComposer";
import { MessageReactions } from "./MessageReactions";
import { MessageReaderMarks } from "./MessageReaders";
import { MessageReplyPreview } from "./MessageReplyPreview";
import { MusicShareCard } from "./MusicShareCard";
import { TweetShareCard } from "./TweetShareCard";
import { UserSiteBadges } from "./UserSiteBadges";

const ACTION_VISIBILITY =
	"pointer-events-none opacity-0 transition-opacity duration-150 group-hover/message:pointer-events-auto group-hover/message:opacity-100 has-focus-visible:pointer-events-auto has-focus-visible:opacity-100 has-aria-expanded:pointer-events-auto has-aria-expanded:opacity-100";

const LONG_PRESS_MOVE_TOLERANCE_PX = 8;

/** 正文与引用在气泡里，发送状态、读者头像和回应在气泡外。 */
export interface MessageBubbleProps {
	message: ChatMessage;
	sending?: Pick<OutgoingMessage, "status" | "progress" | "error">;
	onRetry?: () => void;
	onRetryMessage?: (clientMessageID: string) => void;
	currentUserID: string;
	/** 会话形态决定已读回执是否提供成员名单。 */
	conversationKind: ConversationKind;
	/** 房主在联邦房间的持有站点可结束成员发起的投票。 */
	canClosePoll?: boolean;
	highlighted: boolean;
	emoteMap: Record<string, CommentEmoteRef>;
	showSender: boolean;
	showSenderName: boolean;
	/** 发送者在当前房间内的角色（仅群聊传入，用于在消息头展示房主/房管）。 */
	senderRole?: MemberRole;
	lastInGroup?: boolean;
	/** 与上一条同属一组但不相连，两条之间多留一点空。 */
	startsBlock?: boolean;
	messageRef?: (node: HTMLElement | null) => void;
	registerMessageNode?: (messageID: string, node: HTMLElement | null) => void;
	onDelete?: () => void;
	onDeleteMessage?: (messageID: string) => void;
	onImage: NonNullable<ChatMessageContentProps["onImage"]>;
	/** 合并多图堆叠打开整组灯箱预览。 */
	onImages?: (
		media: readonly ChatMedia[],
		index: number,
		triggerElement: HTMLElement | null,
	) => void;
	/** 视频消息打开灯箱播放预览。 */
	onVideo?: (media: ChatMedia, snapshot: VideoSnapshot) => void;
	/** 点击发送者或已读成员名字时追加提及。 */
	onMention?: (user: ChatUser) => void;
	onReply?: () => void;
	onReplyMessage?: (message: ChatMessage) => void;
	onReplyTo?: () => void;
	onReplyToMessage?: (messageID: string) => void;
	/** 只读会话：已有回应照常显示，不能再增删。 */
	readOnly?: boolean;
	animateIn: boolean;
}

/**
 * 同组消息共用头像，长按打开消息菜单。
 *
 * @remarks 代码块占用气泡可用宽度，普通文本保持内容宽度；
 * inline-size 容器不贡献内容固有宽度，必须同时约束消息列与正文。
 */
export const MessageBubble = memo(function MessageBubble({
	animateIn,
	message: incoming,
	sending,
	onRetry,
	onRetryMessage,
	currentUserID,
	conversationKind,
	canClosePoll = false,
	emoteMap,
	highlighted,
	showSender,
	showSenderName,
	senderRole,
	lastInGroup = true,
	startsBlock = false,
	messageRef,
	registerMessageNode,
	onDelete,
	onDeleteMessage,
	onImage,
	onImages,
	onVideo,
	onMention,
	onReply,
	onReplyMessage,
	onReplyTo,
	onReplyToMessage,
	readOnly = false,
}: MessageBubbleProps) {
	const articleRef = useRef<HTMLElement | null>(null);
	const message = useMessageDissolve(
		useMemo(() => withSentPreviews(incoming), [incoming]),
		articleRef,
	);
	useLayoutEffect(() => holdSentPreviews(message), [message]);
	// 又来新消息时 animateIn 会变回 false；换掉元素会重新挂载，正在播放的语音就断了
	const [entering] = useState(animateIn);
	const handleNodeRef = useCallback(
		(node: HTMLElement | null) => {
			articleRef.current = node;
			messageRef?.(node);
			registerMessageNode?.(message.id, node);
		},
		[messageRef, registerMessageNode, message.id],
	);
	const handleRetry = onRetry
		? onRetry
		: onRetryMessage
			? () => onRetryMessage(message.client_message_id ?? "")
			: undefined;
	const handleDelete = onDelete
		? onDelete
		: onDeleteMessage
			? () => onDeleteMessage(message.id)
			: undefined;
	const handleReply = onReply
		? onReply
		: onReplyMessage
			? () => onReplyMessage(message)
			: undefined;
	const handleReplyTo = onReplyTo
		? onReplyTo
		: onReplyToMessage && message.reply_to && !message.reply_to.is_deleted
			? () => onReplyToMessage(message.reply_to?.id ?? "")
			: undefined;
	const appearance = useChatAppearance(message.sender.id);
	const mine = message.sender.id === currentUserID;
	const isBotReply =
		message.sender.is_bot && message.type === "text" && !message.card && !message.poll;
	const [editing, setEditing] = useState(false);
	const mergedEmote = useMemo(
		() => (message.custom_emote ? { ...emoteMap, ...message.custom_emote } : emoteMap),
		[emoteMap, message.custom_emote],
	);
	const standaloneMedia = useMemo(
		() => resolveStandaloneChatMedia(message, mergedEmote),
		[message, mergedEmote],
	);
	const body = standaloneMedia
		? "caption" in standaloneMedia
			? (standaloneMedia.caption ?? "")
			: ""
		: message.type === "image"
			? imageBubbleContent(message)
			: (message.content ?? "");
	const linkPreview = useMemo(() => parseChatLinks(body), [body]);
	const [actionsOpen, setActionsOpen] = useState(false);
	const [readersOpen, setReadersOpen] = useState(false);
	const actionTrigger = useRef<HTMLButtonElement>(null);
	/** 手指按在消息上期间保留；open 可重复调用。 */
	const longPress = useRef<{ x: number; y: number; timer: number; open: () => void } | null>(
		null,
	);
	const openedByTouch = useRef(false);
	const suppressNextClickRef = useRef(false);
	const suppressClickTimer = useRef<number | null>(null);
	const clearLongPress = () => {
		window.clearTimeout(longPress.current?.timer);
		longPress.current = null;
	};
	const cancelLongPressOnMove = (event: PointerEvent) => {
		const origin = longPress.current;
		if (!origin) {
			return;
		}
		if (
			Math.hypot(event.clientX - origin.x, event.clientY - origin.y) >
			LONG_PRESS_MOVE_TOLERANCE_PX
		) {
			clearLongPress();
		}
	};
	const startLongPress = (event: PointerEvent) => {
		if (event.pointerType !== "touch" || editing || sending || message.is_deleted) {
			return;
		}
		let startedOnMedia = false;
		if (event.target instanceof Element) {
			const interactive = event.target.closest(
				"button, a, input, textarea, [contenteditable]",
			);
			// 独立图片/贴纸本身用 button 包裹，语音气泡几乎铺满按钮，放行其上的触屏长按以便唤起消息菜单与添加回应；
			// 其余按钮/链接保持原交互，语音进度条要留给拖动。
			if (interactive) {
				if (
					interactive.matches("input") ||
					!interactive.closest("[data-chat-standalone-media], [data-chat-voice-bubble]")
				) {
					return;
				}
				startedOnMedia = true;
			}
		}
		clearLongPress();
		openedByTouch.current = false;
		const open = () => {
			window.clearTimeout(longPress.current?.timer);
			openedByTouch.current = true;
			if (startedOnMedia) {
				suppressNextClickRef.current = true;
				if (suppressClickTimer.current !== null) {
					window.clearTimeout(suppressClickTimer.current);
				}
				suppressClickTimer.current = window.setTimeout(() => {
					suppressNextClickRef.current = false;
					suppressClickTimer.current = null;
				}, 400);
			}
			setActionsOpen(true);
		};
		longPress.current = {
			x: event.clientX,
			y: event.clientY,
			timer: window.setTimeout(open, 500),
			open,
		};
	};
	/** Android 的长按时长可以短于 500ms，系统菜单先到时会取消手势，所以在这里拦下并直接打开消息菜单。 */
	const handleTouchContextMenu = (event: MouseEvent) => {
		if (!longPress.current) return;
		event.preventDefault();
		longPress.current.open();
	};
	/** 没有识别出长按的浏览器会在松手时补一次点击，落在菜单外就把刚打开的菜单关掉。 */
	const keepMenuOnRelease = (event: TouchEvent) => {
		if (!openedByTouch.current) return;
		openedByTouch.current = false;
		event.preventDefault();
	};
	const handleLongPressClickCapture = (event: MouseEvent) => {
		if (!suppressNextClickRef.current) return;
		suppressNextClickRef.current = false;
		if (suppressClickTimer.current !== null) {
			window.clearTimeout(suppressClickTimer.current);
			suppressClickTimer.current = null;
		}
		event.preventDefault();
		event.stopPropagation();
	};
	const openReactionPicker = () => {
		suppressNextClickRef.current = false;
		articleRef.current?.querySelector<HTMLButtonElement>(".v-reaction__add")?.click();
	};
	useEffect(
		() => () => {
			window.clearTimeout(longPress.current?.timer);
			window.clearTimeout(suppressClickTimer.current ?? undefined);
		},
		[],
	);

	if (message.type === "system") {
		return (
			<div ref={handleNodeRef} className="my-2 flex justify-center">
				<p className="px-3 py-1 text-center text-xs text-muted-foreground">
					{message.content}
				</p>
			</div>
		);
	}

	const hasBody = linkPreview.displayContent.trim() !== "";
	// 外站语音的文字带自定义表情时，表情图片和语音放在同一组媒体里
	const voice =
		message.type === "voice"
			? message.media?.find((item) => item.mime_type.startsWith("audio/"))
			: undefined;
	/** 默认气泡把名字放在第一行；卡片、图片和选过外观的气泡仍放在上方。 */
	const nameInBubble =
		appearance.bubble_theme_id === "" &&
		(hasBody || Boolean(voice)) &&
		!standaloneMedia &&
		!isBotReply &&
		!message.poll &&
		!message.card &&
		!message.is_deleted;
	const sender =
		showSender && !mine && showSenderName ? (
			<div
				data-chat-sender
				className={cn(
					"flex max-w-full flex-wrap items-center gap-1.5 text-sm leading-[1.35]",
					nameInBubble ? "mb-0.5" : "mb-1",
				)}
			>
				<button
					aria-label={`提及 ${message.sender.display_name}`}
					className="min-w-0 truncate rounded text-left font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
					disabled={!onMention}
					onClick={() => onMention?.(message.sender)}
					style={{ color: senderNameColor(message.sender) }}
					type="button"
				>
					{message.sender.display_name}
				</button>
				{message.sender.is_bot && (
					<Tag size="sm" tone="accent">
						灵伴
					</Tag>
				)}
				{!message.sender.is_bot && <UserSiteBadges user={message.sender} />}
				{conversationKind === "room" && senderRole === "owner" && (
					<Tag size="sm" tone="neutral">
						房主
					</Tag>
				)}
				{conversationKind === "room" && senderRole === "admin" && (
					<Tag size="sm" tone="neutral">
						房管
					</Tag>
				)}
				{message.sender.federation_id && (
					<span
						className="truncate text-xs text-muted-foreground"
						title={message.sender.federation_id}
					>
						{message.sender.federation_id.split("@")[1]}
					</span>
				)}
				<AppearanceBadgeStrip badgeIDs={appearance.badge_ids} />
			</div>
		) : undefined;
	const hasReactions = Boolean(message.reactions?.length);
	const reply = message.reply_to ? (
		<MessageReplyPreview reference={message.reply_to} onClick={handleReplyTo} />
	) : undefined;
	const share =
		message.type === "music_share" && message.music_share ? (
			<MusicShareCard song={message.music_share} />
		) : message.type === "tweet_share" ? (
			<TweetShareCard tweet={message.shared_tweet ?? { id: message.id, is_deleted: true }} />
		) : null;
	const cards = (
		<>
			<ChatLinkCards links={linkPreview.links} mine={mine} inBubble={hasBody} />
			{share && <div className="max-w-full text-card-foreground not-first:mt-2">{share}</div>}
		</>
	);
	const text = (
		<>
			{hasBody && (
				<ChatMessageContent
					content={body}
					emote={mergedEmote}
					mentions={message.mentions}
					viewerID={currentUserID}
					inlineMedia={
						standaloneMedia && "captionMedia" in standaloneMedia
							? standaloneMedia.captionMedia
							: message.type === "image" || voice
								? message.media
								: undefined
					}
					onImage={onImage}
					separateLinkCards={linkPreview}
				/>
			)}
			{cards}
			{message.edited_at && (
				<span className="text-xs whitespace-nowrap opacity-70">已编辑</span>
			)}
		</>
	);
	const content =
		hasBody || voice ? (
			<BubbleShell
				mine={mine}
				themeId={appearance.bubble_theme_id}
				firstInGroup={showSender}
				lastInGroup={lastInGroup}
				hung={hasReactions}
			>
				{nameInBubble && sender}
				{!standaloneMedia && reply}
				{voice ? (
					<ChatVoice media={voice} text={body.trim()}>
						{body.trim() ? text : undefined}
					</ChatVoice>
				) : (
					text
				)}
			</BubbleShell>
		) : (
			<div
				className={cn(
					"flex min-w-0 max-w-full flex-col",
					mine ? "items-end" : "items-start",
				)}
			>
				{!standaloneMedia && reply && (
					<div className="mb-1.5 max-w-64 rounded-xl border border-border/60 bg-muted/65 px-2.5 py-1.5 text-sm sm:max-w-72">
						{reply}
					</div>
				)}
				{cards}
			</div>
		);
	const standalone = standaloneMedia ? (
		<ChatStandaloneMedia
			layout={standaloneMedia}
			mine={mine}
			reply={reply}
			caption={body ? content : undefined}
			onImage={onImage}
			onGalleryOpen={onImages}
			onVideo={onVideo}
		/>
	) : undefined;
	const isStickerOnly =
		message.type === "image" &&
		Boolean(message.media?.length) &&
		Boolean(message.media?.every((item) => item.emoji_size === "sticker")) &&
		!message.content?.trim();
	const canEdit =
		mine &&
		!readOnly &&
		!message.poll &&
		!message.card &&
		message.type !== "music_share" &&
		message.type !== "tweet_share" &&
		message.type !== "voice" &&
		message.type !== "file" &&
		!isStickerOnly;
	const reactions = (
		<MessageReactions
			conversationId={message.conversation_id}
			messageId={message.id}
			currentUserId={currentUserID}
			disabled={Boolean(sending) || message.is_deleted}
			deleted={message.is_deleted}
			readOnly={readOnly}
			reactions={message.reactions ?? []}
			mine={mine}
		/>
	);
	const isStandaloneBlock =
		(!hasBody && !voice) ||
		Boolean(message.poll) ||
		Boolean(message.card) ||
		Boolean(standaloneMedia) ||
		Boolean(message.bot_reply);
	const articleClassName = cn(
		"group/message relative col-start-1 row-span-2 grid min-w-0 grid-rows-subgrid transition-shadow duration-300",
		// 触屏长按留给消息菜单。编辑时要能选字，Safari 会把祖先的 user-select: none 用到输入框上。
		!editing && "pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]",
		!showSender &&
			(isStandaloneBlock
				? "mt-2"
				: startsBlock
					? "mt-1.75"
					: "mt-0.75 [[data-chat-standalone]+&]:mt-2 [[data-chat-hung]+&]:mt-2.5"),
		highlighted && "rounded-lg ring-2 ring-ring ring-offset-2 ring-offset-background",
	);
	const articleBody = (
		<>
			<div
				className={cn("row-start-1 flex min-w-0 items-end gap-2.5", mine && "justify-end")}
			>
				{!mine && <div className="size-9 shrink-0" />}
				<div
					className={cn(
						"relative flex min-w-0 flex-col has-[.v-code-block]:w-full has-[kizuna-card]:w-full",
						mine
							? "max-w-[78%] items-end"
							: "max-w-[calc((100%-2.875rem)*0.78)] items-start",
					)}
				>
					{!(nameInBubble && !editing) && sender}
					<div
						data-chat-message-body
						className="relative min-w-0 max-w-full has-[.v-code-block]:w-full has-[kizuna-card]:w-full"
					>
						{editing && !message.is_deleted ? (
							<MessageEditComposer
								conversationKind={conversationKind}
								currentUserID={currentUserID}
								message={message}
								onClose={() => setEditing(false)}
							/>
						) : message.is_deleted ? (
							<div className="rounded-xl border border-dashed border-destructive/30 bg-destructive/5 px-3 py-2 text-xs italic text-muted-foreground">
								<TriangleAlert
									{...iconProps(14, "mr-1.5 inline text-destructive")}
								/>
								消息已被管理员删除
							</div>
						) : message.poll ? (
							<FederationPollCard message={message} canClose={mine || canClosePoll} />
						) : message.card ? (
							<FederationCard message={message} readOnly={readOnly} />
						) : isBotReply ? (
							<BotReplyMessage
								message={message}
								viewerID={currentUserID}
								emote={mergedEmote}
								onImage={onImage}
								replyPreview={reply}
								themeId={appearance.bubble_theme_id}
								firstInGroup={showSender}
								lastInGroup={lastInGroup}
								hung={hasReactions}
								standalone={standalone}
							/>
						) : (
							(standalone ?? content)
						)}
					</div>
				</div>
				{mine && !editing && !message.is_deleted && (
					<div
						data-chat-message-outside
						className="relative -order-1 mb-0.75 flex h-6.5 shrink-0 items-center empty:hidden"
					>
						{sending ? (
							<MessageDeliveryStatus
								sending={sending}
								onRetry={handleRetry}
								mediaKind={
									message.type === "video" ||
									message.type === "voice" ||
									message.type === "file"
										? message.type
										: "image"
								}
							/>
						) : (
							<MessageReaderMarks
								message={message}
								onMention={onMention}
								open={readersOpen}
								onOpenChange={setReadersOpen}
								returnFocusRef={actionTrigger}
							/>
						)}
					</div>
				)}
				{!editing && !message.is_deleted && (
					<div
						data-chat-message-actions
						className={cn(
							"relative flex w-17 shrink-0 items-center gap-1 pointer-coarse:w-0 pointer-coarse:gap-0 pointer-coarse:overflow-hidden pointer-coarse:has-focus-visible:w-17 pointer-coarse:has-focus-visible:gap-1 pointer-coarse:has-focus-visible:overflow-visible pointer-coarse:has-aria-expanded:overflow-visible",
							// 菜单以里面的按钮定位，按钮被完全裁掉时菜单不显示；打开时只取消裁切，不占宽度，气泡不会变窄。
							actionsOpen && "pointer-coarse:overflow-visible",
							mine
								? "order-first flex-row-reverse pointer-coarse:-mr-2 pointer-coarse:has-focus-visible:mr-0"
								: "pointer-coarse:-ml-2 pointer-coarse:has-focus-visible:ml-0",
						)}
					>
						<div
							className={cn(
								ACTION_VISIBILITY,
								actionsOpen &&
									"pointer-fine:pointer-events-auto pointer-fine:opacity-100",
							)}
						>
							{!sending && (
								<BubbleTimestamp
									className={cn(
										"absolute bottom-full whitespace-nowrap pointer-coarse:hidden",
										mine ? "right-2" : "left-2",
									)}
									time={message.created_at}
								/>
							)}
							<MessageActions
								message={message}
								triggerRef={actionTrigger}
								readStatus={
									mine && !sending
										? isGroupKind(conversationKind)
											? "group"
											: "direct"
										: undefined
								}
								onShowReaders={
									mine && isGroupKind(conversationKind) && !sending
										? () => setReadersOpen(true)
										: undefined
								}
								open={actionsOpen}
								onOpenChange={setActionsOpen}
								disabled={Boolean(sending)}
								onEdit={canEdit ? () => setEditing(true) : undefined}
								onReply={handleReply}
								onAddReaction={
									!readOnly && !sending && currentUserID
										? openReactionPicker
										: undefined
								}
								onDelete={handleDelete}
							/>
						</div>
						{!hasReactions && <div className={ACTION_VISIBILITY}>{reactions}</div>}
					</div>
				)}
			</div>
			<div
				data-chat-message-footer
				className={cn(
					"relative z-1 row-start-2 flex min-w-0",
					// 回应挂在气泡下沿，和气泡叠一点
					hasReactions && !editing && "-mt-1.25 px-3.5",
					mine
						? "max-w-[78%] justify-end justify-self-end"
						: "ml-11.5 max-w-[calc((100%-2.875rem)*0.78)] justify-start",
				)}
			>
				{!editing && hasReactions && <div className="min-w-0 max-w-full">{reactions}</div>}
			</div>
		</>
	);

	if (entering) {
		return (
			<motion.article
				ref={handleNodeRef}
				data-testid={`chat-message-${message.id}`}
				data-chat-standalone={isStandaloneBlock || undefined}
				data-chat-hung={hasReactions || undefined}
				initial={{ opacity: 0 }}
				animate={{ opacity: 1 }}
				transition={{ duration: 0.15 }}
				onClickCapture={handleLongPressClickCapture}
				onContextMenu={handleTouchContextMenu}
				onPointerDown={startLongPress}
				onPointerMove={cancelLongPressOnMove}
				onPointerLeave={clearLongPress}
				onPointerCancel={clearLongPress}
				onPointerUp={clearLongPress}
				onTouchEnd={keepMenuOnRelease}
				className={articleClassName}
			>
				{articleBody}
			</motion.article>
		);
	}

	return (
		<article
			ref={handleNodeRef}
			data-testid={`chat-message-${message.id}`}
			data-chat-standalone={isStandaloneBlock || undefined}
			data-chat-hung={hasReactions || undefined}
			onClickCapture={handleLongPressClickCapture}
			onContextMenu={handleTouchContextMenu}
			onPointerDown={startLongPress}
			onPointerMove={cancelLongPressOnMove}
			onPointerLeave={clearLongPress}
			onPointerCancel={clearLongPress}
			onPointerUp={clearLongPress}
			onTouchEnd={keepMenuOnRelease}
			className={articleClassName}
		>
			{articleBody}
		</article>
	);
});

import type { CommentEmoteRef } from "@entities/comment/model/types";
import type { VideoSnapshot } from "@shared/ui/video-preview";
import { iconProps, Tag } from "@violet/ui";
import { cn } from "cn";
import { Reply } from "lucide-react";
import { AnimatePresence } from "motion/react";
import {
	type KeyboardEvent,
	memo,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useChatMotion } from "../hooks/use-chat-motion";
import { useMessageDissolve } from "../hooks/use-message-dissolve";
import { useMessageGestures } from "../hooks/use-message-gestures";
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
import { BubbleShell } from "./bubble-shell";
import { ChatLinkCards } from "./ChatLinkCards";
import { ChatMessageContent, type ChatMessageContentProps } from "./ChatMessageContent";
import { ChatStandaloneMedia } from "./ChatStandaloneMedia";
import { ChatVoice } from "./ChatVoice";
import { FederationCard } from "./FederationCard";
import { FederationPollCard } from "./FederationPoll";
import { MessageBuds } from "./MessageBuds";
import { MessageDeliveryStatus } from "./MessageDeliveryStatus";
import { MessageEditComposer } from "./MessageEditComposer";
import { MessageMenu } from "./MessageMenu";
import { MessageReaderMarks } from "./MessageReaders";
import { MessageReplyPreview } from "./MessageReplyPreview";
import { MessageToolbar } from "./MessageToolbar";
import { MusicShareCard } from "./MusicShareCard";
import { TweetShareCard } from "./TweetShareCard";
import { UserSiteBadges } from "./UserSiteBadges";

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
/** 跳到一条消息时，过这么久才荡开水波，毫秒。 */
const ARRIVE_MS = 360;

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
	const chatMotion = useChatMotion();
	const lastEdit = useRef(message.edited_at);
	useLayoutEffect(() => {
		if (lastEdit.current === message.edited_at) return;
		lastEdit.current = message.edited_at;
		if (articleRef.current) chatMotion?.bump(articleRef.current);
	}, [message.edited_at, chatMotion]);
	useEffect(() => {
		if (!highlighted) return;
		// 等列表滚停再荡开，不然看不出是哪一条
		const timer = window.setTimeout(() => {
			if (articleRef.current) chatMotion?.pulse(articleRef.current);
		}, ARRIVE_MS);
		return () => window.clearTimeout(timer);
	}, [highlighted, chatMotion]);
	// 又来新消息时 animateIn 会变回 false，入场方式只看刚出现的那一刻
	const [enter] = useState(() =>
		!animateIn
			? undefined
			: incoming.id.startsWith("local:") && incoming.sender.id === currentUserID
				? "send"
				: "arrive",
	);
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
	const [menuOpen, setMenuOpen] = useState(false);
	const [menuOnReactions, setMenuOnReactions] = useState(false);
	const [readersOpen, setReadersOpen] = useState(false);
	const actionTrigger = useRef<HTMLButtonElement>(null);
	const menuOpener = useRef<HTMLElement | null>(null);
	const openMenu = (reactions = false) => {
		const focused = document.activeElement;
		menuOpener.current =
			focused === articleRef.current ? articleRef.current : actionTrigger.current;
		setMenuOnReactions(reactions);
		setMenuOpen(true);
	};
	const operable = !sending && !message.is_deleted && !editing;
	const gestures = useMessageGestures({
		articleRef,
		onSwipe: chatMotion?.swipe,
		disabled: !operable,
		onOpenMenu: () => openMenu(),
		onReply: handleReply,
	});
	const canReact = operable && !readOnly && Boolean(currentUserID);
	/** 焦点停在消息上时：回车开菜单，R 回复，E 回应。 */
	const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		if (event.target !== event.currentTarget || !operable) return;
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const key = event.key.toLowerCase();
		if (key === "enter") openMenu();
		else if (key === "r" && handleReply) handleReply();
		else if (key === "e" && canReact) openMenu(true);
		else return;
		event.preventDefault();
	};
	const closeMenu = (restoreFocus: boolean) => {
		setMenuOpen(false);
		if (restoreFocus) menuOpener.current?.focus({ preventScroll: true });
	};

	const hasReactions = Boolean(message.reactions?.length);
	// 最后一个回应收回时还要留着它；从没有过回应的消息不必挂上整套表情目录
	const everReacted = useRef(false);
	everReacted.current ||= hasReactions;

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
	const lakeBubble = appearance.bubble_theme_id === "";
	const barePicture = standaloneMedia?.kind === "emoji" || standaloneMedia?.kind === "sticker";
	/** 默认气泡里的图片、视频和文件。选过外观的气泡边框不一，这些内容仍放在外面。 */
	const mediaInBubble = lakeBubble && Boolean(standaloneMedia) && !barePicture;
	const cardsOnly =
		lakeBubble &&
		!standaloneMedia &&
		!hasBody &&
		!voice &&
		(linkPreview.links.length > 0 ||
			Boolean(message.music_share) ||
			message.type === "tweet_share");
	const fill =
		mediaInBubble && standaloneMedia?.kind !== "file"
			? "media"
			: cardsOnly
				? "cards"
				: undefined;
	/** 默认气泡把名字放在第一行，灵伴的过程也在同一个气泡里；贴纸、确认卡和选过外观的气泡仍放在上方。 */
	const nameInBubble =
		lakeBubble &&
		(hasBody ||
			Boolean(voice) ||
			isBotReply ||
			mediaInBubble ||
			cardsOnly ||
			Boolean(message.poll)) &&
		!barePicture &&
		!message.card &&
		!message.is_deleted;
	const sender =
		showSender && !mine && showSenderName ? (
			<div
				data-chat-sender
				className={cn(
					"flex max-w-full flex-wrap items-center gap-1.5 text-sm leading-[1.35]",
					!nameInBubble ? "mb-1" : fill ? "px-2.5 pt-1.25 pb-0.5" : "mb-0.5",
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
			<ChatLinkCards
				links={linkPreview.links}
				mine={mine}
				inBubble={hasBody || cardsOnly}
				stretch={cardsOnly}
			/>
			{share && (
				<div
					className={cn(
						"max-w-full text-card-foreground not-first:mt-2",
						cardsOnly && "*:w-full",
					)}
				>
					{share}
				</div>
			)}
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
	const shell = {
		mine,
		themeId: appearance.bubble_theme_id,
		firstInGroup: showSender,
		lastInGroup,
		hung: hasReactions,
	};
	const content =
		hasBody || voice || cardsOnly ? (
			<BubbleShell {...shell} fill={fill}>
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
	const media = standaloneMedia && (
		<ChatStandaloneMedia
			layout={standaloneMedia}
			mine={mine}
			inBubble={mediaInBubble}
			sending={sending}
			reply={mediaInBubble ? undefined : reply}
			caption={body && !mediaInBubble ? content : undefined}
			onImage={onImage}
			onGalleryOpen={onImages}
			onVideo={onVideo}
		/>
	);
	const standalone =
		media && mediaInBubble ? (
			<BubbleShell {...shell} fill={fill}>
				{sender}
				{reply}
				{media}
				{body && <div className={fill ? "px-2.5 pt-1.75 pb-1.25" : "mt-1.5"}>{text}</div>}
			</BubbleShell>
		) : (
			media
		);
	const poll = message.poll && (
		<FederationPollCard message={message} canClose={mine || canClosePoll} />
	);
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
	/** 没有气泡，和上下的消息不相连。 */
	const isStandaloneBlock = !nameInBubble && (lakeBubble || !hasBody || Boolean(standaloneMedia));
	const articleClassName = cn(
		"group/message relative touch-pan-y outline-none focus-visible:[&_[data-chat-message-body]]:outline-2 focus-visible:[&_[data-chat-message-body]]:outline-offset-3 focus-visible:[&_[data-chat-message-body]]:outline-ring [&_[data-chat-message-body]]:rounded-[18px] col-start-1 row-span-2 grid min-w-0 grid-rows-subgrid transition-shadow duration-300",
		// 触屏长按留给消息菜单。编辑时要能选字，Safari 会把祖先的 user-select: none 用到输入框上。
		!editing && "pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]",
		!showSender &&
			(isStandaloneBlock
				? "mt-2"
				: startsBlock
					? "mt-1.75"
					: "mt-0.75 [[data-chat-standalone]+&]:mt-2 [[data-chat-hung]+&]:mt-2.5"),
		highlighted &&
			"motion-reduce:rounded-lg motion-reduce:ring-2 motion-reduce:ring-ring motion-reduce:ring-offset-2 motion-reduce:ring-offset-background",
	);
	const articleBody = (
		<>
			<div
				className={cn(
					"relative row-start-1 flex min-w-0 items-end gap-2.5",
					mine && "justify-end",
				)}
			>
				{!mine && <div className="size-9 shrink-0" />}
				<div
					className={cn(
						"relative flex min-w-0 shrink-0 flex-col has-[.v-code-block]:w-full has-[kizuna-card]:w-full",
						mine
							? "max-w-[78%] items-end"
							: isBotReply
								? "max-w-[min(calc(100%-2.875rem),31.25rem)] items-start"
								: "max-w-[calc((100%-2.875rem)*0.78)] items-start",
					)}
				>
					{!(nameInBubble && !editing) && !message.is_deleted && sender}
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
							<p className="py-1.5 text-[13px] text-muted-foreground">
								消息已被管理员删除
							</p>
						) : poll ? (
							<BubbleShell {...shell}>
								{nameInBubble && sender}
								{poll}
							</BubbleShell>
						) : message.card ? (
							<FederationCard message={message} readOnly={readOnly} />
						) : isBotReply ? (
							<BotReplyMessage
								message={message}
								viewerID={currentUserID}
								emote={mergedEmote}
								onImage={onImage}
								replyPreview={reply}
								sender={nameInBubble && sender}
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
					<MessageToolbar
						mine={mine}
						time={message.created_at}
						disabled={Boolean(sending)}
						menuOpen={menuOpen}
						menuButtonRef={actionTrigger}
						onOpenMenu={() => openMenu()}
						onOpenReactions={canReact ? () => openMenu(true) : undefined}
						onReply={handleReply}
					/>
				)}
				{handleReply && (
					<span
						aria-hidden="true"
						data-chat-swipe-reply=""
						className={cn(
							"pointer-events-none absolute z-1 hidden -translate-1/2 opacity-(--swipe) group-data-swiping/message:block",
							mine ? "text-(--lake-mine-ink)" : "text-primary",
						)}
						style={{ scale: "calc(0.4 + 0.6 * var(--swipe, 0))" }}
					>
						<Reply {...iconProps(20)} />
					</span>
				)}
			</div>
			<div
				data-chat-message-footer
				className={cn(
					"relative z-1 row-start-2 flex min-w-0 flex-wrap gap-x-1.75 gap-y-1",
					// 回应挂在气泡下沿，和气泡叠一点
					"has-[[data-chat-bud]]:-mt-1.25 has-[[data-chat-bud]]:px-3.5",
					mine
						? "max-w-[78%] justify-end justify-self-end"
						: "ml-11.5 max-w-[calc((100%-2.875rem)*0.78)] justify-start",
				)}
			>
				{!editing && everReacted.current && (
					<MessageBuds
						conversationId={message.conversation_id}
						messageId={message.id}
						currentUserId={currentUserID}
						readOnly={readOnly || Boolean(sending) || message.is_deleted}
						reactions={message.reactions ?? []}
						mine={mine}
					/>
				)}
			</div>
			<AnimatePresence>
				{menuOpen && operable && (
					<MessageMenu
						message={message}
						articleRef={articleRef}
						currentUserID={currentUserID}
						mine={mine}
						focusReactions={menuOnReactions}
						canReact={canReact}
						readStatus={
							mine ? (isGroupKind(conversationKind) ? "group" : "direct") : undefined
						}
						onShowReaders={
							mine && isGroupKind(conversationKind)
								? () => setReadersOpen(true)
								: undefined
						}
						onReply={handleReply}
						onEdit={canEdit ? () => setEditing(true) : undefined}
						onDelete={handleDelete}
						onClose={closeMenu}
					/>
				)}
			</AnimatePresence>
		</>
	);

	return (
		<article
			ref={handleNodeRef}
			data-testid={`chat-message-${message.id}`}
			data-chat-standalone={isStandaloneBlock || undefined}
			data-chat-hung={hasReactions || undefined}
			data-chat-break={startsBlock || undefined}
			data-chat-enter={enter}
			{...gestures}
			onKeyDown={handleKeyDown}
			tabIndex={-1}
			className={articleClassName}
		>
			{articleBody}
		</article>
	);
});

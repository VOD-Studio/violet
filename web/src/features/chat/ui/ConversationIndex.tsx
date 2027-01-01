/**
 * 会话索引侧栏：标题、搜索、会话列表与搜索结果（含发起私聊）。
 */

import { stripPlaceholdersForPreview } from "@shared/ui/rich-text-input/use-rich-text-input";
import { QueryClientContext } from "@tanstack/react-query";
import {
	iconProps,
	ScrollArea,
	WaterButton,
	WaterRow,
	WaterSearch,
	WaterSegments,
} from "@violet/ui";
import { cn } from "cn";
import { BellOff, Pin, Plus } from "lucide-react";
import { AnimatePresence } from "motion/react";
import {
	memo,
	type ReactNode,
	type RefObject,
	useContext,
	useDeferredValue,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import {
	prefetchChatConversation,
	useChatContacts,
	useCreateChatConversation,
} from "../api/queries";
import { doingOf, useActiveReplies } from "../hooks/use-active-replies";
import { useChatDraftSummary } from "../hooks/use-chat-draft";
import { useRecentPeople } from "../hooks/use-recent-people";
import type { BrookKind } from "../lib/bot-process";
import {
	conversationLabel,
	conversationTargetUser,
	formatRelativeTime,
	isGroupKind,
	messagePreview,
} from "../lib/conversation";
import { resolveOnline, useChatPresenceStore } from "../model/chat-presence-store";
import { useChatTypingStore } from "../model/chat-typing-store";
import type { ChatConversation, ChatMessage, ChatUser } from "../model/types";
import { AppearanceButton } from "./AppearanceButton";
import { ChatAppearanceButton } from "./appearance/ChatAppearanceButton";
import { ChatAppearanceProvider } from "./appearance/ChatAppearanceProvider";
import { BotTag } from "./BotTag";
import { ChannelDirectory } from "./ChannelDirectory";
import { ChatAvatar } from "./ChatAvatar";
import { ConversationAvatar } from "./ConversationAvatar";
import { GatherPanel } from "./gather/GatherPanel";
import { ListBones, ListNote } from "./ListStates";
import { DropPair } from "./lake/DropPair";
import { LakeShore } from "./lake/LakeShore";
import { MySettings } from "./MySettings";
import { PresenceVisibilityButton } from "./PresenceVisibilityButton";
import { RowBrook } from "./RowBrook";

type ConversationFilter = "all" | "unread" | "channel" | "room" | "direct";

const FILTERS: readonly { value: ConversationFilter; label: string }[] = [
	{ value: "all", label: "全部" },
	{ value: "unread", label: "未读" },
	{ value: "channel", label: "频道" },
	{ value: "room", label: "群聊" },
	{ value: "direct", label: "私信" },
];

/** 筛选后一个也没有时写的话。 */
const EMPTY_TITLES: Record<ConversationFilter, string> = {
	all: "还没有人和你说话",
	unread: "都看过了",
	channel: "还没有频道",
	room: "还没有群聊",
	direct: "还没有私信",
};

interface ConversationIndexProps {
	/** 侧栏元素，列表的底按它的大小画。 */
	hostRef: RefObject<HTMLElement | null>;
	currentUser: ChatUser;
	conversations: ChatConversation[];
	currentUserID: string;
	loading: boolean;
	selectedID: string | null;
	search: string;
	appearanceOpen: boolean;
	onOpenAppearance: () => void;
	showNew: boolean;
	onSearch: (value: string) => void;
	onToggleNew: () => void;
	onSelect: (id: string) => void;
	onCreated: (id: string) => void;
	/** 正在预览的未加入频道。 */
	previewChannelID?: string | null;
	/** 打开未加入频道的预览。 */
	onPreviewChannel?: (id: string) => void;
	/** 标题旁的站点菜单：通知和别的页面。 */
	siteMenu?: ReactNode;
}

export function ConversationIndex({
	hostRef,
	currentUser,
	conversations,
	currentUserID,
	loading,
	selectedID,
	appearanceOpen,
	onOpenAppearance,
	search,
	showNew,
	onSearch,
	onToggleNew,
	onSelect,
	onCreated,
	previewChannelID = null,
	onPreviewChannel,
	siteMenu,
}: ConversationIndexProps) {
	const [filter, setFilter] = useState<ConversationFilter>("all");
	const rowsRef = useRef<HTMLDivElement>(null);
	const filteredConversations = useMemo(
		() =>
			conversations.filter((conversation) => {
				if (filter === "all") return true;
				// 点开后未读会清零，正在看的那个留在原处，列表不会突然少一行
				if (filter === "unread") {
					return conversation.unread_count > 0 || conversation.id === selectedID;
				}
				return conversation.kind === filter;
			}),
		[conversations, filter, selectedID],
	);
	const deferredSearch = useDeferredValue(search.trim());
	const plusRef = useRef<HTMLButtonElement>(null);
	const wasNew = useRef(showNew);
	useEffect(() => {
		if (wasNew.current && !showNew) plusRef.current?.focus({ preventScroll: true });
		wasNew.current = showNew;
	}, [showNew]);
	const browseChannels = () => {
		setFilter("channel");
		onSearch("");
		if (showNew) onToggleNew();
	};

	return (
		<div className="relative flex h-full min-h-0 min-w-0 flex-col">
			<LakeShore hostRef={hostRef} rowsRef={rowsRef} />
			<AnimatePresence>
				{showNew && (
					<NewConversation
						key="new"
						buttonRef={plusRef}
						conversations={conversations}
						currentUserID={currentUserID}
						onClose={onToggleNew}
						onCreated={(id) => {
							setFilter("all");
							onCreated(id);
						}}
						onBrowseChannels={browseChannels}
					/>
				)}
			</AnimatePresence>
			<div className="contents" inert={showNew}>
				<header className="relative shrink-0 px-5 pt-5 pb-2">
					<div className="flex h-11 items-center gap-0.5">
						<h1 className="flex-1 text-28 font-bold text-foreground">聊天</h1>
						{siteMenu}
						<WaterButton
							ref={plusRef}
							iconOnly
							aria-label="发起聊天"
							aria-expanded={showNew}
							onClick={onToggleNew}
							variant="ghost"
						>
							<Plus className="size-6" />
						</WaterButton>
					</div>
					<WaterSearch
						className="mt-2.5 mb-3"
						aria-label="搜索会话和人"
						autoComplete="off"
						placeholder="搜索会话和人"
						value={search}
						onValueChange={onSearch}
					/>
					<WaterSegments
						label="会话类型"
						value={filter}
						onValueChange={setFilter}
						segments={FILTERS}
					/>
				</header>

				<div ref={rowsRef} className="relative min-h-0 flex-1">
					{/* 选中行一直延伸到右边缘，露出湖面；边缘渐隐会把那一块盖住，所以关掉 */}
					<ScrollArea
						aria-label="会话列表内容"
						className="h-full [--v-scroll-area-padding:0.25rem_0_0.5rem] [--v-scroll-area-surface:transparent]"
					>
						{search.trim() ? (
							<SearchResults
								conversations={conversations}
								deferredSearch={deferredSearch}
								currentUserID={currentUserID}
								onCreated={onCreated}
								onSelect={onSelect}
								selectedID={selectedID}
							/>
						) : filter === "channel" ? (
							<ChannelDirectory
								joined={filteredConversations}
								currentUserID={currentUserID}
								selectedID={selectedID}
								previewID={previewChannelID}
								onSelect={onSelect}
								onPreview={(id) => onPreviewChannel?.(id)}
							/>
						) : loading ? (
							<ListBones count={7} />
						) : conversations.length === 0 ? (
							<>
								<DropPair className="mx-auto mt-[12vh] -mb-[10vh]" />
								<ListNote
									alone
									title={EMPTY_TITLES.all}
									detail="找个人聊两句，或者去公开频道看看"
									action={
										<>
											<WaterButton size="sm" onClick={onToggleNew}>
												发起聊天
											</WaterButton>
											<WaterButton
												size="sm"
												variant="soft"
												onClick={browseChannels}
											>
												逛公开频道
											</WaterButton>
										</>
									}
								/>
							</>
						) : filteredConversations.length === 0 ? (
							<ListNote
								alone
								title={EMPTY_TITLES[filter]}
								detail={
									filter === "unread"
										? "没有新消息"
										: "切到「全部」看别的，或者发起一个"
								}
								action={
									filter !== "unread" && (
										<WaterButton variant="soft" size="sm" onClick={onToggleNew}>
											发起聊天
										</WaterButton>
									)
								}
							/>
						) : (
							filteredConversations.map((conversation) => (
								<ConversationRow
									active={conversation.id === selectedID}
									conversation={conversation}
									currentUserID={currentUserID}
									key={conversation.id}
									onSelect={onSelect}
								/>
							))
						)}
					</ScrollArea>
				</div>
				<div
					role="group"
					aria-label="聊天设置"
					className="relative flex shrink-0 items-center gap-0.5 px-4 pt-1.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]"
				>
					<MySettings user={currentUser} />
					<PresenceVisibilityButton />
					<ChatAppearanceButton active={appearanceOpen} onClick={onOpenAppearance} />
					<AppearanceButton />
				</div>
			</div>
		</div>
	);
}

interface NewConversationProps {
	buttonRef: RefObject<HTMLButtonElement | null>;
	conversations: ChatConversation[];
	currentUserID: string;
	onClose: () => void;
	onCreated: (id: string) => void;
	onBrowseChannels: () => void;
}

/** 从加号那里漫开、盖住会话列表的「发起聊天」。 */
function NewConversation({
	buttonRef,
	conversations,
	currentUserID,
	...panel
}: NewConversationProps) {
	const recent = useRecentPeople(conversations, currentUserID);
	return (
		<GatherPanel
			{...panel}
			recent={recent}
			className="md:rounded-r-[30px]"
			origin={(host) => {
				const box = host.getBoundingClientRect();
				const button = buttonRef.current?.getBoundingClientRect();
				if (!button) return { x: box.width, y: 0 };
				return {
					x: button.left + button.width / 2 - box.left,
					y: button.top + button.height / 2 - box.top,
				};
			}}
		/>
	);
}

interface SearchResultsProps {
	conversations: ChatConversation[];
	deferredSearch: string;
	currentUserID: string;
	selectedID: string | null;
	onCreated: (id: string) => void;
	onSelect: (id: string) => void;
}

/** 搜索结果：先是对得上的会话，再是人；点一个人直接开始私聊。 */
function SearchResults({
	conversations,
	deferredSearch,
	currentUserID,
	selectedID,
	onCreated,
	onSelect,
}: SearchResultsProps) {
	const create = useCreateChatConversation();
	const contactsQuery = useChatContacts(deferredSearch, deferredSearch !== "");
	const contacts = contactsQuery.data?.pages.flatMap((page) => page.data) ?? [];

	const startPrivateChat = async (user: ChatUser) => {
		if (create.isPending) return;
		try {
			const conversation = await create.mutateAsync({
				kind: "direct",
				participant_ids: [user.id],
			});
			onCreated(conversation.id);
		} catch {
			toast.error("没打开私聊，看看网络再试一次");
		}
	};

	if (!contactsQuery.isLoading && conversations.length + contacts.length === 0) {
		return <ListNote alone title={`没有找到「${deferredSearch}」`} detail="换个词试试" />;
	}
	return (
		<ChatAppearanceProvider
			currentUserID={currentUserID}
			userIDs={contacts.map((user) => user.id)}
		>
			{conversations.map((conversation) => (
				<ConversationRow
					active={conversation.id === selectedID}
					conversation={conversation}
					currentUserID={currentUserID}
					key={conversation.id}
					onSelect={onSelect}
				/>
			))}
			{(contactsQuery.isLoading || contacts.length > 0) && (
				<section aria-label="人">
					<h3 className="px-5.5 pt-4 pb-1 text-[13px] text-muted-foreground">人</h3>
					{contactsQuery.isLoading ? (
						<ListBones count={3} />
					) : (
						contacts.map((user) => (
							<WaterRow
								key={user.id}
								aria-label={`和 ${user.display_name || user.username} 聊天`}
								className="h-19"
								onClick={() => void startPrivateChat(user)}
								leading={
									<ChatAvatar
										user={user}
										className="size-12.5 text-lg"
										linked={false}
									/>
								}
								title={user.display_name || user.username}
								mark={user.is_bot && <BotTag />}
								detail={`@${user.username}`}
							/>
						))
					)}
				</section>
			)}
		</ChatAppearanceProvider>
	);
}

/** 草稿里的提及换成昵称，表情代码原样去掉；只有表情时也要有字可看。 */
function draftPreview(draft: string, members: ChatConversation["members"]): string {
	if (!draft) return "";
	const mentions = Object.fromEntries(
		(members ?? []).map(({ user }) => [`@(${user.username}:${user.id})`, user]),
	);
	return stripPlaceholdersForPreview(draft, mentions).trim() || "[表情]";
}

/** 一行里只有一道水：有在做事的就跟着它，都在等人点头时水是静的。 */
function rowKind(replies: readonly ChatMessage[]): BrookKind {
	const busy = replies.filter(({ bot_reply }) => !bot_reply?.approval).at(-1);
	return busy ? doingOf(busy).kind : "wait";
}

interface BotDoingLineProps {
	replies: readonly ChatMessage[];
	conversation: ChatConversation;
	currentUserID: string;
}

/** 灵伴在做事时，会话列表的第二行写它在做什么。 */
function BotDoingLine({ replies, conversation, currentUserID }: BotDoingLineProps) {
	const names = [
		...new Map(replies.map(({ sender }) => [sender.id, sender.display_name])).values(),
	];
	const strong = "font-medium text-foreground";
	if (names.length > 1) {
		return (
			<>
				<b className={strong}>{names.join("、")}</b> 都在回
			</>
		);
	}
	const message = replies[replies.length - 1];
	const approval = message.bot_reply?.approval;
	if (approval) {
		const asker = message.reply_to?.sender;
		const decider = approval.user_id ?? asker?.id;
		const name =
			conversation.members?.find(({ user }) => user.id === decider)?.user.display_name ??
			(asker?.id === decider ? asker?.display_name : undefined);
		const mine = conversation.kind === "direct" || decider === currentUserID;
		return (
			<>
				<span className={strong}>
					{mine ? "等你点头" : name ? `等 ${name} 点头` : "等人点头"}
				</span>
				：{approval.title}
			</>
		);
	}
	const doing = doingOf(message);
	return (
		<>
			{conversation.kind !== "direct" && <b className={strong}>{names[0]} </b>}
			<span className={strong}>{doing.label}</span> {doing.text}
		</>
	);
}

export interface ConversationRowProps {
	/** 会话资源。 */
	conversation: ChatConversation;
	/** 当前用户 ID，用于私聊标题排除自己。 */
	currentUserID: string;
	/** 是否为当前选中项。 */
	active: boolean;
	/** 选择会话（直接点击回调）。 */
	onClick?: () => void;
	/** 按会话 ID 选择（引用稳定，便于 React.memo 命中）。 */
	onSelect?: (id: string) => void;
}

export const ConversationRow = memo(function ConversationRow({
	conversation,
	currentUserID,
	active,
	onClick,
	onSelect,
}: ConversationRowProps) {
	const qc = useContext(QueryClientContext);
	const avatarUser = conversationTargetUser(conversation, currentUserID);
	const lastTime = conversation.last_message?.created_at ?? conversation.updated_at;
	const label = conversationLabel(conversation, currentUserID);
	const hasUnreadMention = (conversation.unread_mention_count ?? 0) > 0;
	const muted = conversation.members?.some(
		(member) => member.user.id === currentUserID && member.is_muted,
	);
	const peer =
		conversation.kind === "direct"
			? conversation.members?.find((member) => member.user.id === avatarUser.id)
			: undefined;
	const online = useChatPresenceStore(
		(state) =>
			peer !== undefined &&
			!peer.user.is_bot &&
			resolveOnline(state.overrides, peer.user.id, peer.online),
	);
	const typing = useChatTypingStore((state) =>
		Object.keys(state.typing[conversation.id] ?? {}).some((id) => id !== currentUserID),
	);
	const unsent = useChatDraftSummary(conversation.id);
	const replies = useActiveReplies(conversation);
	// 正在看的会话草稿就在输入框里，不用再提示
	const draft = active ? "" : draftPreview(unsent, conversation.members);
	const prefetch = () => {
		if (!active && qc) {
			prefetchChatConversation(qc, conversation.id);
		}
	};

	return (
		<WaterRow
			data-conversation-id={conversation.id}
			aria-current={active ? "true" : undefined}
			aria-label={`${label}${conversation.is_pinned ? "，已置顶" : ""}${hasUnreadMention ? "，有人提及你" : ""}${conversation.unread_count > 0 ? `，${conversation.unread_count} 条未读消息` : ""}${typing ? "，正在输入" : draft ? "，有未发出的草稿" : ""}`}
			className="relative h-19"
			onPointerEnter={prefetch}
			onPointerDown={prefetch}
			onFocus={prefetch}
			onClick={() => {
				onClick?.();
				onSelect?.(conversation.id);
			}}
			leading={
				<span className="relative">
					<ConversationAvatar
						conversation={conversation}
						currentUserID={currentUserID}
						size={50}
					/>
					{online && (
						<span
							aria-hidden="true"
							className="absolute -right-px -bottom-px size-3.5 rounded-full border-3 border-card bg-(--lake-online)"
						/>
					)}
				</span>
			}
			title={label}
			mark={
				<>
					{conversation.kind === "direct" && avatarUser.is_bot && <BotTag />}
					{muted && (
						<BellOff
							{...iconProps(14, "shrink-0 text-muted-foreground")}
							aria-hidden="true"
						/>
					)}
				</>
			}
			meta={<time>{lastTime ? formatRelativeTime(lastTime) : ""}</time>}
			detail={
				typing ? (
					<span className="font-medium text-primary">正在输入</span>
				) : replies.length > 0 ? (
					<BotDoingLine
						replies={replies}
						conversation={conversation}
						currentUserID={currentUserID}
					/>
				) : draft ? (
					<>
						<span className="text-destructive">草稿：</span>
						{draft}
					</>
				) : conversation.removed ? (
					"你被移出了房间"
				) : conversation.last_message ? (
					<>
						{isGroupKind(conversation.kind) &&
							conversation.last_message.type !== "system" &&
							`${conversation.last_message.sender.id === currentUserID ? "你" : conversation.last_message.sender.display_name}：`}
						{messagePreview(conversation.last_message)}
					</>
				) : conversation.kind === "saved" ? (
					"只有你能看到"
				) : (
					"还没有消息，打个招呼吧"
				)
			}
			badge={
				<>
					{replies.length > 0 && !typing && <RowBrook kind={rowKind(replies)} />}
					{conversation.is_pinned &&
						conversation.unread_count === 0 &&
						replies.length === 0 && (
							<Pin
								{...iconProps(14, "shrink-0 text-muted-foreground")}
								aria-hidden="true"
							/>
						)}
					{hasUnreadMention && (
						<span
							aria-hidden="true"
							className="grid size-5.5 shrink-0 place-items-center rounded-full bg-destructive text-[13px] font-semibold text-destructive-foreground"
						>
							@
						</span>
					)}
					{conversation.unread_count > 0 && (
						<span
							aria-hidden="true"
							className={cn(
								"grid h-5.5 min-w-5.5 shrink-0 place-items-center rounded-full px-1.75 text-[13px] font-semibold tabular-nums",
								muted
									? "bg-selected text-muted-foreground"
									: "bg-destructive text-destructive-foreground",
							)}
						>
							{conversation.unread_count > 99 ? "99+" : conversation.unread_count}
						</span>
					)}
				</>
			}
		/>
	);
});

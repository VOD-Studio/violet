/**
 * 会话索引侧栏：标题、搜索、会话列表与搜索结果（含发起私聊）。
 */

import { stripPlaceholdersForPreview } from "@shared/ui/rich-text-input/use-rich-text-input";
import { QueryClientContext } from "@tanstack/react-query";
import { Avatar, Button, Empty, iconProps, ScrollArea } from "@violet/ui";
import { cn } from "cn";
import { BellOff, Hash, MessageCircle, PenLine, Search, Volume2, VolumeX, X } from "lucide-react";
import {
	memo,
	type ReactNode,
	type RefObject,
	useContext,
	useDeferredValue,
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
import { useChatDraftSummary } from "../hooks/use-chat-draft";
import { useChatSoundMuted } from "../hooks/use-chat-sound-muted";
import { setChatSoundMuted, unlockChatSound } from "../lib/chat-sound";
import {
	conversationLabel,
	conversationTargetUser,
	formatRelativeTime,
	isGroupKind,
	messagePreview,
} from "../lib/conversation";
import { resolveOnline, useChatPresenceStore } from "../model/chat-presence-store";
import { useChatTypingStore } from "../model/chat-typing-store";
import type { ChatConversation, ChatUser } from "../model/types";
import { ChatAppearanceButton } from "./appearance/ChatAppearanceButton";
import { ChatAppearanceProvider } from "./appearance/ChatAppearanceProvider";
import { ChannelDirectory } from "./ChannelDirectory";
import { ChatAvatar } from "./ChatAvatar";
import { ChatContactSkeleton } from "./ChatContactSkeleton";
import { FederationAddressButton } from "./FederationAddress";
import { LakeShore } from "./lake/LakeShore";
import { ScenePicker } from "./lake/ScenePicker";
import { WaterSegments } from "./lake/WaterSegments";
import { NewConversationForm } from "./NewConversationForm";
import { PresenceVisibilityButton } from "./PresenceVisibilityButton";
import { RoomAvatar } from "./RoomAvatar";

type ConversationFilter = "all" | "unread" | "channel" | "room" | "direct";

const FILTERS: readonly { value: ConversationFilter; label: string }[] = [
	{ value: "all", label: "全部" },
	{ value: "unread", label: "未读" },
	{ value: "channel", label: "频道" },
	{ value: "room", label: "群聊" },
	{ value: "direct", label: "私信" },
];

const EMPTY_TITLES: Record<ConversationFilter, string> = {
	all: "还没有会话",
	unread: "都看完了",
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
	const contactsEnabled = Boolean(deferredSearch);
	const soundMuted = useChatSoundMuted();

	return (
		<div className="relative flex h-full min-h-0 min-w-0 flex-col">
			<LakeShore hostRef={hostRef} rowsRef={rowsRef} />
			<header className="relative shrink-0 px-5 pt-5 pb-2">
				<div className="flex h-11 items-center justify-between gap-3">
					<h1 className="text-28 font-bold text-foreground">聊天</h1>
					<Button
						iconOnly
						aria-label="新建会话"
						className={cn(
							"size-10.5 rounded-full text-foreground",
							showNew && "bg-secondary",
						)}
						onClick={onToggleNew}
						variant="ghost"
					>
						<PenLine className="size-5" />
					</Button>
				</div>
				<div className="mt-2.5 mb-3 flex h-11 items-center gap-2.5 rounded-full bg-secondary ps-4 pe-1.5 text-muted-foreground has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-ring">
					<Search aria-hidden="true" className="size-4.5 shrink-0" />
					<input
						aria-label="搜索会话、用户或群聊"
						type="search"
						autoComplete="off"
						onChange={(event) => onSearch(event.target.value)}
						placeholder="搜索会话或联系人"
						value={search}
						className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground max-md:text-base [&::-webkit-search-cancel-button]:hidden"
					/>
					{search && (
						<Button
							iconOnly
							aria-label="清空搜索"
							className="size-8 rounded-full"
							onClick={() => onSearch("")}
							variant="ghost"
						>
							<X {...iconProps(16)} />
						</Button>
					)}
				</div>
				<WaterSegments
					label="会话类型"
					value={filter}
					onValueChange={setFilter}
					segments={FILTERS}
				/>
			</header>
			<NewConversationForm open={showNew} onCreated={onCreated} onClose={onToggleNew} />

			<div ref={rowsRef} className="relative min-h-0 flex-1">
				{/* 选中行一直延伸到右边缘，露出湖面；边缘渐隐会把那一块盖住，所以关掉 */}
				<ScrollArea
					aria-label="会话列表内容"
					className="h-full [--v-scroll-area-padding:0.25rem_0_0.5rem] [--v-scroll-area-surface:transparent]"
				>
					{search.trim() ? (
						<SearchResults
							contactsEnabled={contactsEnabled}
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
						<ConversationSkeleton />
					) : conversations.length === 0 ? (
						<ConversationEmpty onCreate={onToggleNew} />
					) : filteredConversations.length === 0 ? (
						<Empty
							variant="plain"
							title={EMPTY_TITLES[filter]}
							description={
								filter === "unread"
									? "有新消息时会出现在这里。"
									: "切换到全部查看已有会话，或新建会话。"
							}
							action={
								<Button variant="outline" size="sm" onClick={onToggleNew}>
									新建会话
								</Button>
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
				<ChatAvatar user={currentUser} className="size-8.5 text-sm" linked={false} />
				<span className="mx-2 min-w-0 flex-1 truncate text-[15px] font-semibold">
					{currentUser.display_name || currentUser.username}
				</span>
				<Button
					iconOnly
					variant="ghost"
					className="size-9 rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
					aria-label={soundMuted ? "开启新消息提示音" : "关闭新消息提示音"}
					aria-pressed={!soundMuted}
					title={soundMuted ? "已静音提示音，点击开启" : "新消息提示音已开启，点击关闭"}
					onClick={() => {
						const nextMuted = !soundMuted;
						setChatSoundMuted(nextMuted);
						if (!nextMuted) unlockChatSound();
					}}
				>
					{soundMuted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
				</Button>
				<FederationAddressButton />
				<PresenceVisibilityButton />
				<ScenePicker userID={currentUserID} />
				<ChatAppearanceButton active={appearanceOpen} onClick={onOpenAppearance} />
			</div>
		</div>
	);
}

interface SearchResultsProps {
	conversations: ChatConversation[];
	deferredSearch: string;
	contactsEnabled: boolean;
	currentUserID: string;
	selectedID: string | null;
	onCreated: (id: string) => void;
	onSelect: (id: string) => void;
}

function SearchResults({
	conversations,
	deferredSearch,
	contactsEnabled,
	currentUserID,
	selectedID,
	onCreated,
	onSelect,
}: SearchResultsProps) {
	const create = useCreateChatConversation();
	const [busyID, setBusyID] = useState<string | null>(null);
	const contactsQuery = useChatContacts(deferredSearch, contactsEnabled);
	const contacts = contactsQuery.data?.pages.flatMap((page) => page.data) ?? [];

	const startPrivateChat = async (user: ChatUser) => {
		setBusyID(user.id);
		try {
			const conversation = await create.mutateAsync({
				kind: "direct",
				participant_ids: [user.id],
			});
			onCreated(conversation.id);
		} catch {
			toast.error("无法发起私聊", { description: "请稍后重试" });
		} finally {
			setBusyID(null);
		}
	};

	return (
		<ChatAppearanceProvider
			currentUserID={currentUserID}
			userIDs={contacts.map((user) => user.id)}
		>
			<div className="space-y-4">
				<SearchResultSection label="已有会话" count={conversations.length}>
					{conversations.length > 0 ? (
						conversations.map((conversation) => (
							<ConversationRow
								active={conversation.id === selectedID}
								conversation={conversation}
								currentUserID={currentUserID}
								key={conversation.id}
								onSelect={onSelect}
							/>
						))
					) : (
						<Empty variant="compact" title="没有匹配的会话" />
					)}
				</SearchResultSection>
				<SearchResultSection label="用户" count={contacts.length}>
					{contactsQuery.isLoading ? (
						<ChatContactSkeleton />
					) : contacts.length > 0 ? (
						<div className="space-y-1">
							{contacts.map((user) => (
								<div
									className="group flex items-center gap-3 px-5 py-3"
									key={user.id}
								>
									<ChatAvatar user={user} className="size-12 shrink-0" />
									<div className="min-w-0 flex-1">
										<p className="truncate text-[15px] font-semibold text-foreground">
											{user.display_name}
										</p>
										<p className="mt-0.5 truncate text-sm text-muted-foreground">
											@{user.username}
										</p>
									</div>
									<Button
										aria-label={`发起与${user.display_name}的私聊`}
										disabled={busyID !== null}
										loading={busyID === user.id}
										onClick={() => void startPrivateChat(user)}
										size="sm"
										className="h-8 shrink-0 px-2.5 text-xs"
										leftIcon={<MessageCircle {...iconProps(14)} />}
									>
										<span className="sr-only sm:not-sr-only sm:ml-1">私聊</span>
									</Button>
								</div>
							))}
						</div>
					) : (
						<Empty variant="compact" title="没有匹配的用户" />
					)}
				</SearchResultSection>
			</div>
		</ChatAppearanceProvider>
	);
}

function SearchResultSection({
	label,
	count,
	children,
}: {
	label: string;
	count: number;
	children: ReactNode;
}) {
	return (
		<section>
			<div className="mb-2 flex items-center justify-between px-5 text-xs text-muted-foreground">
				<span>{label}</span>
				<span className="tabular-nums">{count}</span>
			</div>
			{children}
		</section>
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
	// 正在看的会话草稿就在输入框里，不用再提示
	const draft = active ? "" : draftPreview(unsent, conversation.members);
	const prefetch = () => {
		if (!active && qc) {
			prefetchChatConversation(qc, conversation.id);
		}
	};

	return (
		<button
			data-conversation-id={conversation.id}
			aria-current={active ? "true" : undefined}
			aria-label={`${label}${hasUnreadMention ? "，有人提及你" : ""}${conversation.unread_count > 0 ? `，${conversation.unread_count} 条未读消息` : ""}${typing ? "，正在输入" : draft ? "，有未发出的草稿" : ""}`}
			className="flex h-19 w-full min-w-0 items-center gap-3 rounded-3xl ps-5 pe-5 text-left text-foreground focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring"
			onPointerEnter={prefetch}
			onPointerDown={prefetch}
			onFocus={prefetch}
			onClick={() => {
				onClick?.();
				onSelect?.(conversation.id);
			}}
			type="button"
		>
			<span className="relative shrink-0">
				{conversation.kind === "channel" ? (
					<Avatar size={48} icon={<Hash className="size-5" />} alt="" />
				) : conversation.kind === "room" ? (
					<RoomAvatar members={conversation.members} size={48} />
				) : (
					<ChatAvatar user={avatarUser} className="size-12.5 text-lg" linked={false} />
				)}
				{online && (
					<span
						aria-hidden="true"
						className="absolute -right-px -bottom-px size-3.5 rounded-full border-3 border-card bg-(--lake-online)"
					/>
				)}
			</span>
			<span className="grid min-w-0 flex-1 grid-cols-1 gap-0.5">
				<span className="flex items-center gap-1.5">
					<strong className="min-w-0 truncate text-base font-semibold">{label}</strong>
					{conversation.kind === "direct" && avatarUser.is_bot && (
						<span className="shrink-0 rounded-full bg-selected px-1.75 text-xs/4.5 font-medium text-muted-foreground">
							灵伴
						</span>
					)}
					{muted && (
						<BellOff
							{...iconProps(14, "shrink-0 text-muted-foreground")}
							aria-hidden="true"
						/>
					)}
					<time className="ms-auto shrink-0 text-[13px] text-muted-foreground">
						{lastTime ? formatRelativeTime(lastTime) : ""}
					</time>
				</span>
				<span className="flex items-center gap-1.5">
					<span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
						{typing ? (
							<span className="font-medium text-primary">正在输入…</span>
						) : draft ? (
							<>
								<span className="text-destructive">草稿：</span>
								{draft}
							</>
						) : conversation.last_message ? (
							<>
								{isGroupKind(conversation.kind) &&
									conversation.last_message.type !== "system" &&
									`${conversation.last_message.sender.id === currentUserID ? "你" : conversation.last_message.sender.display_name}：`}
								{messagePreview(conversation.last_message)}
							</>
						) : (
							"还没有消息，打个招呼吧"
						)}
					</span>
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
				</span>
			</span>
		</button>
	);
});

export function ConversationSkeleton() {
	return (
		<div className="space-y-2 px-3 py-1">
			{Array.from({ length: 5 }, (_, index) => (
				<div className="flex items-center gap-3 p-2" key={index}>
					<div className="size-12 animate-pulse rounded-full bg-secondary/80" />
					<div className="flex-1 space-y-1.5">
						<div className="h-3 w-2/3 animate-pulse rounded bg-secondary/80" />
						<div className="h-2.5 w-1/2 animate-pulse rounded bg-secondary/60" />
					</div>
				</div>
			))}
		</div>
	);
}

export function ConversationEmpty({ onCreate }: { onCreate: () => void }) {
	return (
		<Empty
			variant="plain"
			title="还没有会话"
			description="发起一次私聊或创建群聊即可建立连接。"
			action={
				<Button onClick={onCreate} size="sm" variant="outline">
					<PenLine {...iconProps(14)} />
					新建会话
				</Button>
			}
		/>
	);
}

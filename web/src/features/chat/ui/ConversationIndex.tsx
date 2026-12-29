/**
 * 会话索引侧栏：标题、搜索、会话列表与搜索结果（含发起私聊）。
 */

import { QueryClientContext } from "@tanstack/react-query";
import {
	Avatar,
	Button,
	Empty,
	Input,
	iconProps,
	ListHighlight,
	ListHighlightItem,
	ScrollArea,
	Segmented,
} from "@violet/ui";
import { cn } from "cn";
import { Hash, MessageCircle, Plus, Search, Volume2, VolumeX } from "lucide-react";
import { memo, type ReactNode, useContext, useDeferredValue, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	prefetchChatConversation,
	useChatContacts,
	useCreateChatConversation,
} from "../api/queries";
import { useChatSoundMuted } from "../hooks/use-chat-sound-muted";
import { setChatSoundMuted, unlockChatSound } from "../lib/chat-sound";
import {
	conversationLabel,
	conversationTargetUser,
	formatRelativeTime,
	isGroupKind,
	messagePreview,
} from "../lib/conversation";
import type { ChatConversation, ChatUser } from "../model/types";
import { ChatAppearanceButton } from "./appearance/ChatAppearanceButton";
import { ChatAppearanceProvider } from "./appearance/ChatAppearanceProvider";
import { ChannelDirectory } from "./ChannelDirectory";
import { ChatAvatar } from "./ChatAvatar";
import { ChatContactSkeleton } from "./ChatContactSkeleton";
import { FederationAddressButton } from "./FederationAddress";
import { NewConversationForm } from "./NewConversationForm";
import { PresenceVisibilityButton } from "./PresenceVisibilityButton";
import { RoomAvatar } from "./RoomAvatar";

interface ConversationIndexProps {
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
	const [filter, setFilter] = useState<"all" | "channel" | "room" | "direct">("all");
	const filteredConversations = useMemo(
		() =>
			conversations.filter(
				(conversation) => filter === "all" || conversation.kind === filter,
			),
		[conversations, filter],
	);
	const deferredSearch = useDeferredValue(search.trim());
	const contactsEnabled = Boolean(deferredSearch);
	const soundMuted = useChatSoundMuted();

	return (
		<div className="flex h-full min-h-0 min-w-0 flex-col">
			<header className="shrink-0 px-4 pb-3 pt-4">
				<div className="flex h-9 items-center justify-between gap-3 pb-0">
					<h1 className="text-xl font-semibold tracking-tight text-foreground">聊天</h1>
					<Button
						iconOnly
						aria-label="新建会话"
						className={cn("text-foreground", showNew && "bg-secondary")}
						onClick={onToggleNew}
						size="md"
						variant="ghost"
					>
						<Plus className="size-5" />
					</Button>
				</div>
				<div className="pt-4">
					<Input
						aria-label="搜索会话、用户或群聊"
						type="search"
						clearable
						clearLabel="清空搜索"
						leading={<Search />}
						onChange={(event) => onSearch(event.target.value)}
						placeholder="搜索会话或联系人"
						value={search}
					/>
				</div>
				<div className="pt-2">
					<Segmented
						aria-label="会话类型"
						block
						value={filter}
						onValueChange={setFilter}
						segments={[
							{ value: "all", label: "全部" },
							{ value: "channel", label: "频道" },
							{ value: "room", label: "群聊" },
							{ value: "direct", label: "私信" },
						]}
					/>
				</div>
			</header>
			<NewConversationForm open={showNew} onCreated={onCreated} onClose={onToggleNew} />

			<ScrollArea
				aria-label="会话列表内容"
				className="min-h-0 flex-1 [--v-scroll-area-padding:0.25rem_0.5rem_0.75rem] [--v-scroll-area-surface:var(--card)]"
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
						title={filter === "room" ? "还没有群聊" : "还没有私信"}
						description="切换到全部查看已有会话，或新建会话。"
						action={
							<Button variant="outline" size="sm" onClick={onToggleNew}>
								新建会话
							</Button>
						}
					/>
				) : (
					<ListHighlight>
						<div className="space-y-0.5">
							{filteredConversations.map((conversation) => (
								<ConversationRow
									active={conversation.id === selectedID}
									conversation={conversation}
									currentUserID={currentUserID}
									key={conversation.id}
									onSelect={onSelect}
								/>
							))}
						</div>
					</ListHighlight>
				)}
			</ScrollArea>
			<div
				role="group"
				aria-label="聊天设置"
				className="flex shrink-0 items-center gap-2 border-t border-border px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:py-5"
			>
				<span className="mr-auto text-xs text-muted-foreground">隐私与外观</span>
				<Button
					iconOnly
					size="sm"
					variant="ghost"
					aria-label={soundMuted ? "开启新消息提示音" : "关闭新消息提示音"}
					aria-pressed={!soundMuted}
					title={soundMuted ? "已静音提示音，点击开启" : "新消息提示音已开启，点击关闭"}
					onClick={() => {
						const nextMuted = !soundMuted;
						setChatSoundMuted(nextMuted);
						if (!nextMuted) unlockChatSound();
					}}
				>
					{soundMuted ? (
						<VolumeX {...iconProps(16, "text-muted-foreground")} />
					) : (
						<Volume2 {...iconProps(16)} />
					)}
				</Button>
				<FederationAddressButton />
				<PresenceVisibilityButton />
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
						<ListHighlight>
							<div className="space-y-1">
								{conversations.map((conversation) => (
									<ConversationRow
										active={conversation.id === selectedID}
										conversation={conversation}
										currentUserID={currentUserID}
										key={conversation.id}
										onSelect={onSelect}
									/>
								))}
							</div>
						</ListHighlight>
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
									className="group flex items-center gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-secondary"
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
			<div className="mb-2 flex items-center justify-between px-2 text-xs text-muted-foreground">
				<span>{label}</span>
				<span className="tabular-nums">{count}</span>
			</div>
			{children}
		</section>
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
	const prefetch = () => {
		if (!active && qc) {
			prefetchChatConversation(qc, conversation.id);
		}
	};

	return (
		<ListHighlightItem selected={active}>
			<button
				data-conversation-id={conversation.id}
				aria-current={active ? "true" : undefined}
				aria-label={`${label}${hasUnreadMention ? "，有人提及你" : ""}${conversation.unread_count > 0 ? `，${conversation.unread_count} 条未读消息` : ""}`}
				className={cn(
					"group relative flex min-h-19 w-full min-w-0 items-center gap-3 rounded-xl px-3 py-3 text-left",
					active
						? "font-medium text-foreground"
						: "text-foreground/90 hover:text-foreground",
				)}
				onPointerEnter={prefetch}
				onPointerDown={prefetch}
				onFocus={prefetch}
				onClick={() => {
					onClick?.();
					onSelect?.(conversation.id);
				}}
				type="button"
			>
				<div className="shrink-0">
					{conversation.kind === "channel" ? (
						<Avatar size={48} icon={<Hash className="size-5" />} alt="" />
					) : conversation.kind === "room" ? (
						<RoomAvatar members={conversation.members} size={48} />
					) : (
						<ChatAvatar user={avatarUser} className="size-12 text-lg" linked={false} />
					)}
				</div>
				<span className="min-w-0 flex-1">
					<span className="flex items-center justify-between gap-2">
						<span className="flex min-w-0 items-center gap-1.5">
							<strong className="min-w-0 truncate text-[15px] font-semibold text-foreground">
								{label}
							</strong>
							{conversation.kind === "direct" && avatarUser.is_bot && (
								<span className="shrink-0 rounded-full bg-secondary px-1.5 py-px text-[10px] leading-4 text-muted-foreground">
									灵伴
								</span>
							)}
						</span>
						<time className="shrink-0 text-xs leading-5 text-muted-foreground">
							{lastTime ? formatRelativeTime(lastTime) : ""}
						</time>
					</span>
					<span className="mt-0.5 flex items-center justify-between gap-2">
						<span className="truncate text-sm leading-5 text-muted-foreground">
							{hasUnreadMention && (
								<span className="mr-1 font-medium text-destructive">[有人@我]</span>
							)}
							{conversation.last_message ? (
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
						<span className="flex shrink-0 items-center gap-1">
							{hasUnreadMention && (
								<span
									aria-hidden="true"
									className="flex size-5 items-center justify-center rounded-full bg-destructive/15 text-xs font-semibold leading-none text-destructive"
								>
									@
								</span>
							)}
							{conversation.unread_count > 0 && (
								<span
									aria-hidden="true"
									className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-medium leading-none text-primary-foreground tabular-nums"
								>
									{conversation.unread_count > 99
										? "99+"
										: conversation.unread_count}
								</span>
							)}
						</span>
					</span>
				</span>
			</button>
		</ListHighlightItem>
	);
});

export function ConversationSkeleton() {
	return (
		<div className="space-y-2 px-1 py-1">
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
					<Plus {...iconProps(14)} />
					新建会话
				</Button>
			}
		/>
	);
}

import { Avatar, WaterButton } from "@violet/ui";
import { ArrowLeft, Hash, Search, UserRound, UsersRound } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { type ReactNode, type Ref, useEffect, useRef } from "react";
import { conversationLabel, conversationTargetUser, isGroupKind } from "../lib/conversation";
import type { ChatConversation, ChatMember } from "../model/types";
import { ChatAvatar } from "./ChatAvatar";
import { ConversationStatusLine } from "./ConversationStatusLine";
import { RoomAvatar } from "./RoomAvatar";

interface ConversationHeaderProps {
	conversation: ChatConversation;
	currentUserID: string;
	members: ChatMember[];
	headingRef: Ref<HTMLHeadingElement>;
	onBack: () => void;
	showDetails: boolean;
	onToggleDetails: () => void;
	searchOpen: boolean;
	searchContent: ReactNode;
	onToggleSearch: () => void;
	/** 消息正在拉取或后台切回同步时在顶栏副标题展示状态。 */
	syncing?: boolean;
}

/** 会话标题与在场角色共享一个头部，详情只覆盖正文右侧。 */
export function ConversationHeader({
	conversation,
	currentUserID,
	members,
	headingRef,
	onBack,
	showDetails,
	onToggleDetails,
	searchOpen,
	searchContent,
	onToggleSearch,
	syncing = false,
}: ConversationHeaderProps) {
	const details = useRef<HTMLButtonElement>(null);
	const wasOpen = useRef(showDetails);
	const searchButton = useRef<HTMLButtonElement>(null);
	const wasSearching = useRef(searchOpen);
	useEffect(() => {
		if (wasOpen.current && !showDetails) {
			details.current?.focus({ preventScroll: true });
		}
		wasOpen.current = showDetails;
	}, [showDetails]);
	useEffect(() => {
		if (wasSearching.current && !searchOpen) {
			searchButton.current?.focus({ preventScroll: true });
		}
		wasSearching.current = searchOpen;
	}, [searchOpen]);
	const people = isGroupKind(conversation.kind);
	return (
		<header className="relative mr-(--chat-side,0px) flex h-16 shrink-0 items-center gap-1 px-3 md:h-21 md:ps-7 md:pe-5">
			<WaterButton
				iconOnly
				aria-label="返回会话列表"
				className="md:hidden"
				onClick={onBack}
				variant="ghost"
			>
				<ArrowLeft className="size-5.5" />
			</WaterButton>
			<div className="relative flex min-w-0 flex-1 items-center gap-3">
				<div className="shrink-0">
					{conversation.kind === "channel" ? (
						<Avatar
							size={40}
							className="size-11"
							icon={<Hash className="size-5.5" />}
							alt=""
						/>
					) : conversation.kind === "room" ? (
						<RoomAvatar
							members={members.length > 0 ? members : conversation.members}
							size={44}
						/>
					) : (
						<ChatAvatar
							user={conversationTargetUser(conversation, currentUserID)}
							className="size-11"
							linked={false}
						/>
					)}
				</div>
				<div className="min-w-0 flex-1">
					<h2
						ref={headingRef}
						tabIndex={-1}
						className="truncate text-lg leading-snug font-bold text-foreground outline-none"
					>
						{conversationLabel(conversation, currentUserID)}
					</h2>
					<ConversationStatusLine
						conversation={conversation}
						currentUserID={currentUserID}
						members={members}
						syncing={syncing}
					/>
				</div>
				{/* 点标题也能打开资料；键盘和读屏走右边的按钮 */}
				<button
					type="button"
					tabIndex={-1}
					aria-hidden="true"
					className="absolute inset-0"
					onClick={onToggleDetails}
				/>
			</div>
			<WaterButton
				ref={searchButton}
				iconOnly
				aria-label="搜索消息"
				aria-expanded={searchOpen}
				className="[--v-water-button-hover:color-mix(in_oklab,var(--card)_60%,transparent)]"
				onClick={onToggleSearch}
				variant="ghost"
			>
				<Search className="size-5.5" />
			</WaterButton>
			<AnimatePresence>{searchOpen && searchContent}</AnimatePresence>
			<WaterButton
				ref={details}
				iconOnly
				aria-label="打开会话详情"
				aria-expanded={showDetails}
				className="[--v-water-button-hover:color-mix(in_oklab,var(--card)_60%,transparent)]"
				onClick={onToggleDetails}
				variant="ghost"
			>
				{people ? <UsersRound className="size-5.5" /> : <UserRound className="size-5.5" />}
			</WaterButton>
		</header>
	);
}

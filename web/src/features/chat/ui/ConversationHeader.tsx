import { WaterButton } from "@violet/ui";
import { ChevronLeft, Search, UserRound, UsersRound } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { type ReactNode, type Ref, useEffect, useRef } from "react";
import { conversationLabel, isGroupKind } from "../lib/conversation";
import type { ChatConversation, ChatMember } from "../model/types";
import { ConversationAvatar } from "./ConversationAvatar";
import { ConversationStatusLine } from "./ConversationStatusLine";

interface ConversationHeaderProps {
	conversation: ChatConversation;
	currentUserID: string;
	members: ChatMember[];
	headingRef: Ref<HTMLHeadingElement>;
	onBack: () => void;
	showDetails: boolean;
	onToggleDetails: () => void;
	/** 标题和按钮之间的置顶条。 */
	pinned?: ReactNode;
	searchOpen: boolean;
	searchContent: ReactNode;
	onToggleSearch: () => void;
	/** 消息正在拉取或后台切回同步时在顶栏副标题展示状态。 */
	syncing?: boolean;
}

/** 会话标题与在场角色共享一个头部，资料栏打开时整条让出宽度。 */
export function ConversationHeader({
	conversation,
	currentUserID,
	members,
	headingRef,
	onBack,
	showDetails,
	onToggleDetails,
	pinned,
	searchOpen,
	searchContent,
	onToggleSearch,
	syncing = false,
}: ConversationHeaderProps) {
	const searchButton = useRef<HTMLButtonElement>(null);
	const wasSearching = useRef(searchOpen);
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
				<ChevronLeft className="size-6" />
			</WaterButton>
			<div className="relative flex min-w-32 flex-1 items-center gap-3">
				<div className="shrink-0">
					<ConversationAvatar
						conversation={conversation}
						currentUserID={currentUserID}
						members={members}
						size={44}
					/>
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
			<div
				className="flex justify-end transition-opacity data-searching:pointer-events-none data-searching:opacity-0 md:min-w-0 md:shrink md:basis-107.5"
				data-searching={searchOpen || undefined}
				inert={searchOpen}
			>
				{pinned}
			</div>
			<WaterButton
				ref={searchButton}
				iconOnly
				data-pin-fallback=""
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
				iconOnly
				aria-label="会话资料"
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

/**
 * 聊天工作区：会话索引侧栏 + 会话面板的顶层布局与选中态编排。
 */

import { useMe } from "@features/auth/api/queries";
import { Link } from "@tanstack/react-router";
import { Empty, WaterButton } from "@violet/ui";
import { cn } from "cn";
import { AnimatePresence } from "motion/react";
import {
	type ReactNode,
	useCallback,
	useDeferredValue,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useAllChatConversations, useChatConversation } from "../api/queries";
import { ChatDraftProvider } from "../hooks/use-chat-draft";
import { type LakeDrop, LakeDropProvider } from "../hooks/use-chat-motion";
import { useSideRoom } from "../hooks/use-side-room";
import { useChatSelection } from "../hooks/useChatSelection";
import { conversationAppearanceUserIDs } from "../lib/appearance-users";
import { conversationLabel } from "../lib/conversation";
import { AppearancePanel } from "./appearance/AppearancePanel";
import { AppearanceSample } from "./appearance/AppearanceSample";
import { ChatAppearanceProvider } from "./appearance/ChatAppearanceProvider";
import { chatBackgroundClassName, useChatBackground } from "./appearance/useChatBackground";
import { ChannelPreviewPanel } from "./ChannelPreviewPanel";
import { ConversationIndex } from "./ConversationIndex";
import { ConversationPanel } from "./ConversationPanel";
import { ChatWaiting, EmptyConversation } from "./chat-states";
import { createLakeWave, type LakeWave } from "./lake/lake-wave";
import "./lake/lake-theme.css";
import "./lake/brook.css";

/** 水波从点中的那一行荡开；窄屏列表会收起，改从左侧同一高度开始。 */
function dropAtRow(index: HTMLElement | null, id: string, wave: LakeWave | null) {
	const row = Array.from(
		index?.querySelectorAll<HTMLElement>("[data-conversation-id]") ?? [],
	).find((element) => element.dataset.conversationId === id);
	if (!row || !wave) return;
	const { right, top, height } = row.getBoundingClientRect();
	wave.drop(window.innerWidth < 768 ? 44 : right, top + height / 2, 11);
}

interface ChatWorkspaceProps {
	/** 会话列表标题旁的站点菜单；没加载出来时也要能从这里离开。 */
	siteMenu?: ReactNode;
}

export function ChatWorkspace({ siteMenu }: ChatWorkspaceProps) {
	const { data: me, isError: identityFailed, refetch: reloadIdentity } = useMe();
	const {
		data: loadedConversations,
		isLoading: conversationsLoading,
		isError: conversationsFailed,
		refetch: reloadConversations,
	} = useAllChatConversations();
	const conversations = loadedConversations ?? [];
	const { selectedID, selectConversation, clearSelection } = useChatSelection();
	const [search, setSearch] = useState("");
	const [showDetails, setShowDetails] = useState(false);
	const [showNew, setShowNew] = useState(false);
	const [appearanceOpen, setAppearanceOpen] = useState(false);
	// 未加入的频道不在会话列表里，单独记住正在预览的那个。
	const [previewChannelID, setPreviewChannelID] = useState<string | null>(null);
	const indexRef = useRef<HTMLElement>(null);
	const previousSelection = useRef(selectedID);
	const conversationRef = useRef<HTMLElement>(null);
	const sceneRef = useRef<HTMLDivElement>(null);
	const waveRef = useRef<LakeWave | null>(null);
	const drop = useCallback<LakeDrop>((x, y, strength) => {
		waveRef.current?.drop(x, y, strength);
	}, []);
	const background = useChatBackground(me?.id ?? "");
	const ready = me !== undefined;
	useEffect(() => {
		if (!ready || !sceneRef.current) return;
		const wave = createLakeWave(sceneRef.current, { background });
		waveRef.current = wave;
		return () => {
			waveRef.current = null;
			wave.dispose();
		};
	}, [ready, background]);

	useLayoutEffect(() => {
		const previous = previousSelection.current;
		previousSelection.current = selectedID;
		setShowDetails(false);
		if (selectedID || !previous) {
			return;
		}
		const row = Array.from(
			indexRef.current?.querySelectorAll<HTMLElement>("[data-conversation-id]") ?? [],
		).find((element) => element.dataset.conversationId === previous);
		(row ?? indexRef.current)?.focus({ preventScroll: true });
	}, [selectedID]);

	useSideRoom(conversationRef, appearanceOpen || showDetails);

	const pageHit = conversations.find((conversation) => conversation.id === selectedID) ?? null;
	// 会话列表只有第一页；不在这一页的会话（例如较早加入的频道）单独按 ID 读取。
	const fallback = useChatConversation(
		selectedID && loadedConversations && !pageHit ? selectedID : null,
	);
	const selected = pageHit ?? fallback.data ?? null;
	const deferredSelected = useDeferredValue(selected);
	const filtered = useMemo(() => {
		const query = search.trim().toLowerCase();
		if (!query) {
			return conversations;
		}
		return conversations.filter((conversation) =>
			conversationLabel(conversation, me?.id).toLowerCase().includes(query),
		);
	}, [conversations, me?.id, search]);

	const appearanceUserIDs = useMemo(
		() => conversationAppearanceUserIDs(conversations),
		[conversations],
	);
	const handleSelectConversation = useCallback(
		(id: string) => {
			if (id !== selectedID) dropAtRow(indexRef.current, id, waveRef.current);
			selectConversation(id);
			setPreviewChannelID(null);
		},
		[selectConversation, selectedID],
	);
	const handlePreviewChannel = useCallback(
		(id: string) => {
			clearSelection();
			setPreviewChannelID(id);
			setShowNew(false);
		},
		[clearSelection],
	);
	const handleCreatedConversation = useCallback(
		(id: string) => {
			selectConversation(id);
			setShowNew(false);
		},
		[selectConversation],
	);

	useEffect(() => {
		if (selectedID && !selected && loadedConversations && fallback.isError) {
			clearSelection(true);
		}
	}, [clearSelection, loadedConversations, fallback.isError, selected, selectedID]);

	if (!me) {
		return identityFailed ? (
			<Empty
				variant="plain"
				title="无法加载当前用户"
				action={
					<>
						<WaterButton variant="soft" onClick={() => void reloadIdentity()}>
							重新加载
						</WaterButton>
						<WaterButton asChild variant="ghost">
							<Link to="/">回首页</Link>
						</WaterButton>
					</>
				}
			/>
		) : (
			<ChatWaiting>正在加载聊天</ChatWaiting>
		);
	}

	const currentUser = {
		id: me.id,
		username: me.username,
		display_name: me.display_name ?? "",
		avatar_url: me.avatar_url ?? "",
	};

	return (
		<ChatDraftProvider key={me.id}>
			<LakeDropProvider drop={drop}>
				<ChatAppearanceProvider currentUserID={me.id} userIDs={appearanceUserIDs}>
					<div
						data-scene={background}
						className="chat-lake relative isolate flex min-h-0 w-full flex-1 overflow-hidden"
					>
						<div
							key={background}
							ref={sceneRef}
							aria-hidden="true"
							className={cn(
								"absolute inset-0 -z-10 animate-in overflow-hidden duration-300 fade-in motion-reduce:animate-none",
								chatBackgroundClassName(background),
							)}
						/>
						<aside
							ref={indexRef}
							tabIndex={-1}
							aria-label="会话列表"
							className={cn(
								"relative z-10 flex min-h-0 w-full shrink-0 flex-col outline-none md:flex md:w-80 lg:w-87",
								(appearanceOpen || (previewChannelID && !selectedID)) &&
									"hidden md:flex",
								selectedID &&
									(!conversationsFailed || loadedConversations) &&
									"hidden md:flex",
							)}
						>
							{conversationsFailed && !loadedConversations ? (
								<Empty
									variant="plain"
									title="会话加载失败"
									description="重新加载后继续聊天，未发送的内容仍保留。"
									action={
										<>
											<WaterButton
												variant="soft"
												onClick={() => void reloadConversations()}
											>
												重新加载
											</WaterButton>
											{siteMenu}
										</>
									}
								/>
							) : (
								<ConversationIndex
									hostRef={indexRef}
									siteMenu={siteMenu}
									currentUser={currentUser}
									conversations={filtered}
									currentUserID={me?.id ?? ""}
									loading={conversationsLoading}
									selectedID={selectedID}
									search={search}
									showNew={showNew}
									appearanceOpen={appearanceOpen}
									onOpenAppearance={() => {
										setAppearanceOpen((open) => !open);
										setShowDetails(false);
									}}
									onSearch={setSearch}
									onToggleNew={() => {
										setShowNew((value) => !value);
									}}
									onSelect={handleSelectConversation}
									previewChannelID={previewChannelID}
									onPreviewChannel={handlePreviewChannel}
									onCreated={handleCreatedConversation}
								/>
							)}
						</aside>

						<section
							ref={conversationRef}
							aria-label="聊天区"
							className={cn(
								"relative flex min-h-0 min-w-0 flex-1 flex-col",
								((!selectedID && !previewChannelID) ||
									(conversationsFailed && !selected)) &&
									!appearanceOpen &&
									"hidden md:flex",
								// 手机上外观占下面一截，对话缩到上面，输入栏让开
								appearanceOpen &&
									"max-md:h-[44%] max-md:w-full max-md:flex-none max-md:self-start max-md:[&_[data-chat-composer]]:invisible max-md:[&_section]:[--chat-dock:0px]!",
							)}
						>
							<div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
								{deferredSelected ? (
									<ConversationPanel
										key={deferredSelected.id}
										active={!appearanceOpen}
										conversation={deferredSelected}
										currentUserID={me?.id ?? ""}
										onBack={() => {
											clearSelection();
											setAppearanceOpen(false);
										}}
										onOpenConversation={selectConversation}
										showDetails={showDetails}
										onToggleDetails={() => {
											setShowDetails((value) => !value);
											setAppearanceOpen(false);
										}}
									/>
								) : previewChannelID ? (
									<ChannelPreviewPanel
										key={previewChannelID}
										channelID={previewChannelID}
										currentUserID={me.id}
										onBack={() => setPreviewChannelID(null)}
										onJoined={(id) => {
											setPreviewChannelID(null);
											selectConversation(id);
										}}
									/>
								) : selectedID && (conversationsLoading || fallback.isLoading) ? (
									<ChatWaiting>正在打开会话</ChatWaiting>
								) : appearanceOpen ? (
									<AppearanceSample user={currentUser} />
								) : (
									<EmptyConversation onCreate={() => setShowNew(true)} />
								)}
							</div>
						</section>
						<AnimatePresence>
							{appearanceOpen && (
								<AppearancePanel
									user={currentUser}
									conversationRef={conversationRef}
									onClose={() => setAppearanceOpen(false)}
								/>
							)}
						</AnimatePresence>
					</div>
				</ChatAppearanceProvider>
			</LakeDropProvider>
		</ChatDraftProvider>
	);
}

import {
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { contentMentionsUser } from "../lib/conversation";
import { glideTo, layoutTop } from "../lib/glide-scroll";
import { useChatStreamStore } from "../model/chat-stream-store";
import type { ChatMessage } from "../model/types";
import { useAppearanceScrollFollow } from "./useAppearanceScrollFollow";
import { useChatReadWatermark } from "./useChatReadWatermark";

interface ConversationScrollOptions {
	conversationID: string;
	currentUserID: string;
	messages: ChatMessage[];
	historyLoaded: boolean;
	/** 已加载的消息包含最新一条；缓存里还是旧的时为 false。 */
	latestLoaded: boolean;
	unreadCount: number;
	unreadMentionCount?: number;
	active: boolean;
	showDetails: boolean;
	hasNextPage: boolean;
	isFetchingNextPage: boolean;
	fetchNextPage: () => Promise<unknown>;
}

/** 展开的内容很长时，点的那一行最多让到离顶上这么远，像素。 */
const ROOM_ABOVE = 24;

export interface ConversationScrollState {
	scrollContainerRef: RefObject<HTMLDivElement | null>;
	messageRefs: RefObject<Record<string, HTMLElement | null>>;
	topSentinelRef: RefObject<HTMLDivElement | null>;
	highlightedID: string | null;
	setPendingFocusID: (id: string | null) => void;
	/** 把一条消息带到中间，没加载的先往前翻。 */
	jumpTo: (id: string) => void;
	scrollToBottom: (smooth?: boolean, releaseUnreadBoundary?: boolean) => void;
	showScrollBottom: boolean;
	handleScroll: () => void;
	pauseFollow: () => void;
	/** 让一条消息停在屏幕上原来的地方，来了新消息也不滚；返回的函数解除，原来贴底的再滚到底。 */
	holdMessage: (element: HTMLElement) => () => void;
	/** 按住消息期间展开了 `panel`，下面放不下时整列往上让，`line` 始终留在视口里。 */
	makeRoom: (line: HTMLElement, panel: HTMLElement) => void;
	animateInIds: Set<string>;
	/** 在该消息 ID 之后展示「以下为新消息」分隔线；"__start__" 表示在首条消息之前。 */
	unreadDividerAfterID: string | null;
	/** 离开标签页或上翻历史期间累计到达的未看新消息条数。 */
	unseenNewCount: number;
	/** 未读区间内提及当前用户（含 @所有人）且尚未跳转查看的消息 ID 列表。 */
	unseenMentionIDs: string[];
	/** 展示在悬浮 @ 按钮上的未读提及总数（含更早历史页尚未加载的提及）。 */
	unseenMentionCount: number;
	/** 跳转到下一条未读提及消息（若在更早分页则自动翻页加载）。 */
	jumpToNextMention: () => void;
	/** 视口上方仍有未读消息时的条数；用于顶部向上跳转提示，到达或点击后清零。 */
	unreadAboveCount: number;
	/** 向上跳转到第一条未读消息并关闭顶部未读提示。 */
	jumpToFirstUnread: () => void;
	/** 向下滚动到最新消息底部并解除未读边界锁定。 */
	jumpToUnreadOrBottom: () => void;
}

/** 切回前台后等待同步对账完成前的保护窗口，避免刚切回来就把漏收消息自动滚到底部并标已读。 */
const RESUME_ANCHOR_GRACE_MS = 1800;
/** 进入大积压会话时自动向前回拉未读边界的最大分页数（5 页 ≈ 250 条），避免极端积压刷爆接口。 */
const MAX_UNREAD_BOUNDARY_PAGES = 5;
/** 跳到一条消息时上方留出的距离，够放下未读分隔线。 */
const FOCUS_MARGIN = 24;
const UNREAD_MARGIN = 64;

export function messageMentionsUser(message: ChatMessage, currentUserID: string): boolean {
	if (!currentUserID || message.is_deleted || message.sender.id === currentUserID) {
		return false;
	}
	if (message.mentions) {
		for (const user of Object.values(message.mentions)) {
			if (user.id === currentUserID) return true;
		}
	}
	return contentMentionsUser(message.content, currentUserID);
}

/** 保留历史加载锚点，切走标签页时不把新消息自动滚到底部，并支持未读分隔线与 @ 提及跳转。 */
export function useConversationScroll({
	conversationID,
	currentUserID,
	messages,
	historyLoaded,
	latestLoaded,
	unreadCount,
	unreadMentionCount = 0,
	active,
	showDetails,
	hasNextPage,
	isFetchingNextPage,
	fetchNextPage,
}: ConversationScrollOptions): ConversationScrollState {
	const [pendingFocusID, setPendingFocusID] = useState<string | null>(null);
	const jumpingTo = useRef<string | null>(null);
	const jumpTo = useCallback((id: string) => {
		jumpingTo.current = id;
		setPendingFocusID(id);
	}, []);
	const [highlightedID, setHighlightedID] = useState<string | null>(null);
	const [unreadDividerAfterID, setUnreadDividerAfterID] = useState<string | null>(null);
	const [unseenNewCount, setUnseenNewCount] = useState(0);
	const [awaitingUnreadBoundary, setAwaitingUnreadBoundary] = useState(false);
	const [unreadAboveDismissed, setUnreadAboveDismissed] = useState(false);
	const [unreadAboveVisible, setUnreadAboveVisible] = useState(false);
	const [visitedMentions, setVisitedMentions] = useState<ReadonlySet<string>>(() => new Set());
	const scrollContainerRef = useRef<HTMLDivElement>(null);
	const messageRefs = useRef<Record<string, HTMLElement | null>>({});
	const lastMessage = messages.at(-1);
	const [showScrollBottom, setShowScrollBottom] = useState(false);
	const topSentinelRef = useRef<HTMLDivElement>(null);
	const prependScrollAnchorRef = useRef<number | null>(null);
	const animationBoundary = useRef<{ conversationID: string; time: number } | null>(null);
	const followLatestRef = useRef(true);
	const lastScrollPositionRef = useRef({ top: 0, height: 0 });
	const messagesRef = useRef(messages);
	messagesRef.current = messages;

	// 记录上一次已观察到的服务端消息集合与切后台时的最后一条消息 ID
	const knownMessageIDsRef = useRef<Set<string>>(new Set());
	const initializedConvRef = useRef<string | null>(null);
	const tailIDRef = useRef<string | undefined>(undefined);
	const hiddenAnchorIDRef = useRef<string | null>(null);
	const resumeGraceTimerRef = useRef<number | null>(null);
	const wasSyncingRef = useRef(false);
	const pendingOlderMentionRef = useRef(false);
	const unreadBoundaryPagesRef = useRef(0);
	/** 当前批次的未读消息已被读到底部；分隔线原地保留不跳动，后续再有新一轮未读时才迁移位置。 */
	const dividerReadThroughRef = useRef(false);
	/** 正在滑向某处，调用它停下。 */
	const glidingRef = useRef<(() => void) | null>(null);
	/** 刚进来停在第一条未读上，内容陆续撑开时也不挪走；自己一动手就解除。 */
	const entryHoldRef = useRef<(() => void) | null>(null);
	const latestUnreadRef = useRef(unreadCount);
	latestUnreadRef.current = unreadCount;
	const initialUnreadRef = useRef(unreadCount);
	const streamStatus = useChatStreamStore((state) => state.status);
	const streamStatusRef = useRef(streamStatus);
	streamStatusRef.current = streamStatus;

	const markCurrentMentionsRead = useCallback(() => {
		const current = messagesRef.current;
		if (current.length === 0) return;
		setVisitedMentions((prev) => {
			let changed = false;
			for (const item of current) {
				if (!prev.has(item.id) && messageMentionsUser(item, currentUserID)) {
					changed = true;
					break;
				}
			}
			if (!changed) return prev;
			const next = new Set(prev);
			for (const item of current) {
				if (messageMentionsUser(item, currentUserID)) {
					next.add(item.id);
				}
			}
			return next;
		});
	}, [currentUserID]);

	const leaveEntry = useCallback(() => {
		entryHoldRef.current?.();
		entryHoldRef.current = null;
	}, []);
	/** 所有跳转都从这里走，后来的接替先前的。 */
	const moveTo = useCallback(
		(target: () => number, smooth: boolean) => {
			const container = scrollContainerRef.current;
			if (!container) return;
			leaveEntry();
			glidingRef.current?.();
			if (!smooth) {
				container.scrollTop = Math.max(0, target());
				return;
			}
			let ended = false;
			const stop = glideTo(container, target, () => {
				ended = true;
				glidingRef.current = null;
			});
			if (!ended) glidingRef.current = stop;
		},
		[leaveEntry],
	);

	const scrollToBottom = useCallback(
		(smooth = true, releaseUnreadBoundary = false) => {
			const container = scrollContainerRef.current;
			if (!container) {
				return;
			}
			followLatestRef.current = true;
			hiddenAnchorIDRef.current = null;
			pendingOlderMentionRef.current = false;
			setUnseenNewCount(0);
			setUnreadAboveVisible(false);
			setUnreadAboveDismissed(true);
			if (releaseUnreadBoundary) {
				setAwaitingUnreadBoundary(false);
			}
			if (smooth || releaseUnreadBoundary) {
				dividerReadThroughRef.current = true;
				markCurrentMentionsRead();
			}
			moveTo(() => container.scrollHeight - container.clientHeight, smooth);
		},
		[markCurrentMentionsRead, moveTo],
	);

	const { hold, heldRef } = useAppearanceScrollFollow({
		scrollRef: scrollContainerRef,
		followLatestRef,
		prependAnchorRef: prependScrollAnchorRef,
		glidingRef,
		messageRefs,
		messages,
		conversationID,
	});

	// 切换会话时重置所有锚点与未读分隔线状态
	useLayoutEffect(() => {
		if (!conversationID) {
			return;
		}
		glidingRef.current?.();
		leaveEntry();
		followLatestRef.current = true;
		lastScrollPositionRef.current = { top: 0, height: 0 };
		setPendingFocusID(null);
		setHighlightedID(null);
		setUnreadDividerAfterID(null);
		setUnseenNewCount(0);
		setAwaitingUnreadBoundary(false);
		setUnreadAboveDismissed(false);
		setUnreadAboveVisible(false);
		setVisitedMentions(new Set());
		prependScrollAnchorRef.current = null;
		knownMessageIDsRef.current = new Set();
		initializedConvRef.current = null;
		hiddenAnchorIDRef.current = null;
		pendingOlderMentionRef.current = false;
		unreadBoundaryPagesRef.current = 0;
		dividerReadThroughRef.current = false;
		initialUnreadRef.current = latestUnreadRef.current;
		if (resumeGraceTimerRef.current !== null) {
			window.clearTimeout(resumeGraceTimerRef.current);
			resumeGraceTimerRef.current = null;
		}
	}, [conversationID, leaveEntry]);

	// 监听标签页切换：离开当前标签页时记住最后看到的消息 ID，切回前到达的新消息绝不自动滚到底部。
	useEffect(() => {
		const clearGrace = () => {
			if (resumeGraceTimerRef.current !== null) {
				window.clearTimeout(resumeGraceTimerRef.current);
				resumeGraceTimerRef.current = null;
			}
		};
		const onVisibilityChange = () => {
			if (document.visibilityState !== "visible") {
				clearGrace();
				if (hiddenAnchorIDRef.current === null) {
					const lastReal = [...messagesRef.current]
						.reverse()
						.find((item) => !item.id.startsWith("local:"));
					hiddenAnchorIDRef.current = lastReal?.id ?? "__start__";
				}
				return;
			}
			// 切回前台时保留短暂对账窗口，确保刚补拉回来的新消息仍然按离开前的位置锚定；
			// 若同步/重连仍在进行，不提前清除锚点，交由同步完成后的沉降回调收尾。
			clearGrace();
			resumeGraceTimerRef.current = window.setTimeout(() => {
				resumeGraceTimerRef.current = null;
				const activeSync =
					streamStatusRef.current === "connecting" ||
					streamStatusRef.current === "reconnecting" ||
					streamStatusRef.current === "syncing";
				if (!activeSync && followLatestRef.current) {
					hiddenAnchorIDRef.current = null;
				}
			}, RESUME_ANCHOR_GRACE_MS);
		};
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			clearGrace();
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, []);

	// 同步完成后稍作沉降，若期间未收到漏收新消息再结束后台锚定保护窗口
	useEffect(() => {
		if (
			streamStatus === "connecting" ||
			streamStatus === "syncing" ||
			streamStatus === "reconnecting"
		) {
			wasSyncingRef.current = true;
			return;
		}
		if (
			wasSyncingRef.current &&
			streamStatus === "open" &&
			document.visibilityState === "visible"
		) {
			wasSyncingRef.current = false;
			const timer = window.setTimeout(() => {
				if (followLatestRef.current && unseenNewCount === 0) {
					hiddenAnchorIDRef.current = null;
				}
			}, 150);
			return () => window.clearTimeout(timer);
		}
	}, [streamStatus, unseenNewCount]);

	/** 刚进来：直接出现在第一条未读处，不从别处滚过来。 */
	const enterAt = useCallback(
		(target: HTMLElement) => {
			const container = scrollContainerRef.current;
			if (!container) return;
			moveTo(() => layoutTop(target, container) - UNREAD_MARGIN, false);
			entryHoldRef.current = hold(target);
		},
		[hold, moveTo],
	);
	useEffect(() => {
		// 滑块在视口旁边，拖它也算自己动手
		const container = scrollContainerRef.current?.parentElement;
		if (!container) return;
		const types = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
		for (const type of types) {
			container.addEventListener(type, leaveEntry, { capture: true, passive: true });
		}
		return () => {
			for (const type of types) {
				container.removeEventListener(type, leaveEntry, { capture: true });
			}
			glidingRef.current?.();
		};
	}, [leaveEntry]);

	// 检测会话首次加载的未读边界，以及运行期间新到达消息（尤其是后台标签页期间）
	useLayoutEffect(() => {
		const tailChanged = tailIDRef.current !== lastMessage?.id;
		tailIDRef.current = lastMessage?.id;
		if (!conversationID || messages.length === 0) {
			return;
		}
		const realMessages = messages.filter((item) => !item.id.startsWith("local:"));
		if (realMessages.length === 0) return;

		if (initializedConvRef.current !== conversationID || awaitingUnreadBoundary) {
			const firstInit = initializedConvRef.current !== conversationID;
			// 缓存里还没有那几条未读，从旧的末条往回数会数到很早以前；先停在底部等新的到
			if (firstInit && !latestLoaded && initialUnreadRef.current > 0) {
				scrollToBottom(false);
				return;
			}
			initializedConvRef.current = conversationID;
			if (firstInit) {
				knownMessageIDsRef.current = new Set(realMessages.map((item) => item.id));
			} else {
				const known = knownMessageIDsRef.current;
				const prevTailID = [...realMessages]
					.reverse()
					.find((item) => known.has(item.id))?.id;
				const prevTailIndex = prevTailID
					? realMessages.findIndex((item) => item.id === prevTailID)
					: -1;
				for (let i = prevTailIndex + 1; i < realMessages.length; i++) {
					const item = realMessages[i];
					if (
						!known.has(item.id) &&
						item.sender.id !== currentUserID &&
						!item.is_deleted
					) {
						initialUnreadRef.current += 1;
					}
				}
				for (const item of realMessages) {
					known.add(item.id);
				}
			}
			const initialUnread = initialUnreadRef.current;
			if (initialUnread > 0) {
				let remaining = initialUnread;
				let firstUnreadIndex = realMessages.length;
				for (let i = realMessages.length - 1; i >= 0 && remaining > 0; i--) {
					const msg = realMessages[i];
					if (msg.sender.id !== currentUserID && !msg.is_deleted) {
						remaining--;
						firstUnreadIndex = i;
					}
				}
				// 未读总数超出当前已加载分页且还有更早历史：挂起已读水位并自动翻页找到真实首条未读；
				// 达到自动翻页上限时停止继续拉页，但保持已读水位挂起直到用户主动滚到底部。
				if (remaining > 0 && hasNextPage) {
					followLatestRef.current = false;
					setUnseenNewCount(initialUnread);
					setUnreadDividerAfterID("__start__");
					setAwaitingUnreadBoundary(true);
					return;
				}
				setAwaitingUnreadBoundary(false);
				if (firstUnreadIndex < realMessages.length) {
					const dividerAfter =
						firstUnreadIndex > 0 ? realMessages[firstUnreadIndex - 1].id : "__start__";
					setUnreadDividerAfterID(dividerAfter);
					// 进入时积压较多未读（>3 条）定位到第一条未读，不跳过未读直接滚到底部
					if (initialUnread > 3) {
						followLatestRef.current = false;
						setUnseenNewCount(initialUnread);
						const first = realMessages[firstUnreadIndex].id;
						const target = messageRefs.current[first];
						if (target) {
							enterAt(target);
							setHighlightedID(first);
						} else setPendingFocusID(first);
						return;
					}
				}
			} else {
				setAwaitingUnreadBoundary(false);
			}
			if (firstInit && followLatestRef.current) {
				scrollToBottom(false);
			}
			return;
		}

		// 找出比上一帧新到达的底部消息（排除顶部翻页加载的历史消息）
		const known = knownMessageIDsRef.current;
		const previousTailID = [...realMessages].reverse().find((item) => known.has(item.id))?.id;
		const prevTailIndex = previousTailID
			? realMessages.findIndex((item) => item.id === previousTailID)
			: -1;
		const newlyArrivedFromOthers: ChatMessage[] = [];
		for (let i = prevTailIndex + 1; i < realMessages.length; i++) {
			const item = realMessages[i];
			if (!known.has(item.id) && item.sender.id !== currentUserID && !item.is_deleted) {
				newlyArrivedFromOthers.push(item);
			}
		}
		for (const item of realMessages) {
			known.add(item.id);
		}

		const isHiddenOrResuming =
			document.visibilityState !== "visible" || hiddenAnchorIDRef.current !== null;

		if (newlyArrivedFromOthers.length > 0 && (isHiddenOrResuming || !followLatestRef.current)) {
			// 在后台标签页或向上浏览时收到他人新消息：禁止自动滚到底部，保留当前阅读位置并插入未读分隔线
			followLatestRef.current = false;
			const anchor = hiddenAnchorIDRef.current ?? previousTailID ?? "__start__";
			const readThrough = dividerReadThroughRef.current;
			dividerReadThroughRef.current = false;
			setUnseenNewCount((count) => count + newlyArrivedFromOthers.length);
			setUnreadAboveDismissed(false);
			setUnreadDividerAfterID((prev) => (prev && !readThrough ? prev : anchor));
			return;
		}

		// 回应、编辑只改已有消息，高度变化由 useAppearanceScrollFollow 补偿，这里再滚会多跳一下
		if (
			tailChanged &&
			lastMessage?.id &&
			followLatestRef.current &&
			!heldRef.current &&
			document.visibilityState === "visible"
		) {
			scrollToBottom(false);
		}
	}, [
		awaitingUnreadBoundary,
		conversationID,
		currentUserID,
		enterAt,
		hasNextPage,
		heldRef,
		latestLoaded,
		lastMessage?.id,
		messages,
		scrollToBottom,
	]);

	// 当未读边界在更早分页时持续向前回拉，直至定位到首条未读、达到自动拉页上限或无更早历史。
	useEffect(() => {
		if (!awaitingUnreadBoundary) return;
		if (hasNextPage && !isFetchingNextPage) {
			if (unreadBoundaryPagesRef.current < MAX_UNREAD_BOUNDARY_PAGES) {
				unreadBoundaryPagesRef.current += 1;
				void fetchNextPage();
			}
			return;
		}
		if (!hasNextPage && !isFetchingNextPage) {
			setAwaitingUnreadBoundary(false);
		}
	}, [awaitingUnreadBoundary, fetchNextPage, hasNextPage, isFetchingNextPage]);

	useEffect(() => {
		if (!lastMessage?.id || lastMessage.sender.id !== currentUserID) return;
		leaveEntry();
		if (!heldRef.current) scrollToBottom(false);
	}, [
		lastMessage?.id,
		lastMessage?.sender.id,
		currentUserID,
		scrollToBottom,
		heldRef,
		leaveEntry,
	]);

	useChatReadWatermark({
		conversationID,
		messages,
		unreadCount,
		// 旧的末条先不标已读：提交会取消正在进行的刷新，新消息就到不了
		active: active && latestLoaded && !awaitingUnreadBoundary,
		showDetails,
		scrollContainerRef,
		messageRefs,
	});

	useEffect(() => {
		if (!pendingFocusID) {
			return;
		}
		const target = messageRefs.current[pendingFocusID];
		if (target) {
			const container = scrollContainerRef.current;
			if (container) {
				const centered = jumpingTo.current === pendingFocusID;
				jumpingTo.current = null;
				moveTo(() => {
					// 比屏幕还长的消息从头看起
					const above = centered
						? Math.max(FOCUS_MARGIN, (container.clientHeight - target.offsetHeight) / 2)
						: FOCUS_MARGIN;
					return layoutTop(target, container) - above;
				}, true);
			}
			setHighlightedID(pendingFocusID);
			setPendingFocusID(null);
			return;
		}
		if (hasNextPage && !isFetchingNextPage) {
			void fetchNextPage();
			return;
		}
		if (!hasNextPage && !isFetchingNextPage) {
			toast.info("原消息不可用");
			setPendingFocusID(null);
		}
	}, [fetchNextPage, hasNextPage, isFetchingNextPage, moveTo, pendingFocusID]);

	useEffect(() => {
		if (!highlightedID) {
			return;
		}
		const timer = window.setTimeout(() => setHighlightedID(null), 1400);
		return () => window.clearTimeout(timer);
	}, [highlightedID]);

	const firstUnreadID = useMemo(() => {
		if (!unreadDividerAfterID || messages.length === 0) {
			return null;
		}
		if (unreadDividerAfterID === "__start__") {
			return messages[0]?.id ?? null;
		}
		const idx = messages.findIndex((item) => item.id === unreadDividerAfterID);
		return idx >= 0 ? (messages[idx + 1]?.id ?? null) : null;
	}, [messages, unreadDividerAfterID]);

	const checkUnreadAbove = useCallback(() => {
		const container = scrollContainerRef.current;
		if (!container || !firstUnreadID || unreadAboveDismissed) {
			setUnreadAboveVisible(false);
			return;
		}
		const target = messageRefs.current[firstUnreadID];
		if (!target) {
			setUnreadAboveVisible(awaitingUnreadBoundary);
			return;
		}
		const above =
			target.getBoundingClientRect().top < container.getBoundingClientRect().top - 8;
		setUnreadAboveVisible(above);
	}, [awaitingUnreadBoundary, firstUnreadID, unreadAboveDismissed]);

	useEffect(() => {
		checkUnreadAbove();
	}, [checkUnreadAbove]);

	const handleScroll = useCallback(() => {
		const container = scrollContainerRef.current;
		if (!container) {
			return;
		}
		const { scrollTop, scrollHeight, clientHeight } = container;
		const distance = scrollHeight - scrollTop - clientHeight;
		if (distance <= 24 && document.visibilityState === "visible") {
			const scrolledDownToBottom = scrollTop > lastScrollPositionRef.current.top + 2;
			followLatestRef.current = true;
			hiddenAnchorIDRef.current = null;
			setUnseenNewCount(0);
			if (scrolledDownToBottom) {
				dividerReadThroughRef.current = true;
				setAwaitingUnreadBoundary(false);
				setUnreadAboveVisible(false);
				setUnreadAboveDismissed(true);
				markCurrentMentionsRead();
			}
		} else if (
			!glidingRef.current &&
			scrollHeight === lastScrollPositionRef.current.height &&
			scrollTop < lastScrollPositionRef.current.top - 2
		) {
			followLatestRef.current = false;
		}
		lastScrollPositionRef.current = { top: scrollTop, height: scrollHeight };
		setShowScrollBottom(distance > 150);
		checkUnreadAbove();
	}, [checkUnreadAbove, markCurrentMentionsRead]);

	const pauseFollow = useCallback(() => {
		followLatestRef.current = false;
	}, []);

	const holdMessage = useCallback(
		(element: HTMLElement) => {
			const release = hold(element);
			return () => {
				release();
				const container = scrollContainerRef.current;
				if (!container || !followLatestRef.current || heldRef.current) return;
				const { scrollTop, scrollHeight, clientHeight } = container;
				if (scrollHeight - scrollTop - clientHeight > 2) scrollToBottom(true);
			};
		},
		[hold, heldRef, scrollToBottom],
	);

	const makeRoom = useCallback(
		(line: HTMLElement, panel: HTMLElement) => {
			const container = scrollContainerRef.current;
			const held = heldRef.current;
			if (!container || !held) return;
			const view = container.getBoundingClientRect();
			const dock = Number.parseFloat(getComputedStyle(container).scrollPaddingBottom) || 0;
			const left = container.scrollHeight - container.clientHeight - container.scrollTop;
			const hidden = panel.getBoundingClientRect().bottom - (view.bottom - dock);
			const wanted = Math.min(left, followLatestRef.current ? left : Math.max(0, hidden));
			const most = Math.max(0, line.getBoundingClientRect().top - view.top - ROOM_ABOVE);
			const lift = Math.min(wanted, most);
			if (left - lift > 2) followLatestRef.current = false;
			held.offset -= lift;
			container.scrollTop += lift;
		},
		[heldRef],
	);

	useEffect(() => {
		const container = scrollContainerRef.current;
		const sentinel = topSentinelRef.current;
		if (!container || !sentinel || !hasNextPage) {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries[0]?.isIntersecting && !isFetchingNextPage) {
					prependScrollAnchorRef.current = container.scrollHeight;
					void fetchNextPage();
				}
			},
			{ root: container, rootMargin: "200px" },
		);
		observer.observe(sentinel);
		return () => observer.disconnect();
	}, [hasNextPage, isFetchingNextPage, fetchNextPage]);

	// 翻页前记录 scrollHeight，DOM 更新后按差值回补 scrollTop：避免往上翻历史时
	// 因为顶部插入新内容而把可视区往下顶飘。
	// biome-ignore lint/correctness/useExhaustiveDependencies: messages 仅作触发器，函数体只读写 ref
	useLayoutEffect(() => {
		const container = scrollContainerRef.current;
		const previousHeight = prependScrollAnchorRef.current;
		if (!container || previousHeight === null) {
			return;
		}
		container.scrollTop += container.scrollHeight - previousHeight;
		prependScrollAnchorRef.current = null;
	}, [messages]);

	// 切换时缓存的首屏可以直接到达，不能拿上个会话的时间判断新消息。
	const animateInIds = useMemo(() => {
		const boundary = animationBoundary.current;
		const ids = new Set<string>();
		if (!historyLoaded || boundary?.conversationID !== conversationID) return ids;
		for (const message of messages) {
			if (message.id.startsWith("local:") || Date.parse(message.created_at) > boundary.time) {
				ids.add(message.id);
			}
		}
		return ids;
	}, [conversationID, historyLoaded, messages]);

	// 已加载的空会话也要有边界，第一条实时消息仍然播放入场动画。
	const newest = lastMessage?.created_at;
	useLayoutEffect(() => {
		animationBoundary.current = historyLoaded
			? { conversationID, time: newest ? Date.parse(newest) : -Infinity }
			: null;
	}, [conversationID, historyLoaded, newest]);

	// 计算未读区间内提及自己的消息 ID（按时间正序）
	const unseenMentionIDs = useMemo(() => {
		if (!unreadDividerAfterID && unreadMentionCount <= 0 && unseenNewCount <= 0) {
			return [];
		}
		let startIndex = 0;
		if (unreadDividerAfterID && unreadDividerAfterID !== "__start__") {
			const idx = messages.findIndex((item) => item.id === unreadDividerAfterID);
			startIndex = idx >= 0 ? idx + 1 : 0;
		} else if (!unreadDividerAfterID && unreadMentionCount > 0) {
			// 会话带有服务端未读提及但尚未生成本地分隔线时，从近期未读窗口中定位
			startIndex = Math.max(0, messages.length - Math.max(unreadCount, unreadMentionCount));
		}
		const result: string[] = [];
		for (let i = startIndex; i < messages.length; i++) {
			const item = messages[i];
			if (!visitedMentions.has(item.id) && messageMentionsUser(item, currentUserID)) {
				result.push(item.id);
			}
		}
		return result;
	}, [
		currentUserID,
		messages,
		unreadCount,
		unreadDividerAfterID,
		unreadMentionCount,
		unseenNewCount,
		visitedMentions,
	]);

	const unseenMentionCount =
		unseenMentionIDs.length > 0
			? unseenMentionIDs.length
			: unreadMentionCount > 0 && hasNextPage
				? unreadMentionCount
				: 0;

	// 当用户点击 @ 按钮去加载更早分页中的未读提及时，新分页回来后自动聚焦。
	useEffect(() => {
		if (!pendingOlderMentionRef.current) return;
		if (unseenMentionIDs.length > 0) {
			const targetID = unseenMentionIDs[0];
			pendingOlderMentionRef.current = false;
			followLatestRef.current = false;
			setPendingFocusID(targetID);
			setVisitedMentions((prev) => {
				const next = new Set(prev);
				next.add(targetID);
				return next;
			});
			return;
		}
		if (hasNextPage && !isFetchingNextPage) {
			void fetchNextPage();
			return;
		}
		if (!hasNextPage && !isFetchingNextPage) {
			pendingOlderMentionRef.current = false;
		}
	}, [fetchNextPage, hasNextPage, isFetchingNextPage, unseenMentionIDs]);

	const jumpToNextMention = useCallback(() => {
		const targetID = unseenMentionIDs[0];
		if (!targetID) {
			if (unreadMentionCount > 0 && hasNextPage && !isFetchingNextPage) {
				followLatestRef.current = false;
				pendingOlderMentionRef.current = true;
				void fetchNextPage();
			}
			return;
		}
		followLatestRef.current = false;
		setPendingFocusID(targetID);
		setVisitedMentions((prev) => {
			const next = new Set(prev);
			next.add(targetID);
			return next;
		});
	}, [fetchNextPage, hasNextPage, isFetchingNextPage, unreadMentionCount, unseenMentionIDs]);

	const unreadAboveCount = useMemo(() => {
		if (unreadAboveDismissed || !unreadAboveVisible || !firstUnreadID) {
			return 0;
		}
		if (awaitingUnreadBoundary) {
			return Math.max(initialUnreadRef.current, unseenNewCount);
		}
		const idx = messages.findIndex((item) => item.id === firstUnreadID);
		if (idx < 0) return 0;
		let count = 0;
		for (let i = idx; i < messages.length; i++) {
			const item = messages[i];
			if (item.sender.id !== currentUserID && !item.is_deleted) {
				count += 1;
			}
		}
		return count;
	}, [
		awaitingUnreadBoundary,
		currentUserID,
		firstUnreadID,
		messages,
		unreadAboveDismissed,
		unreadAboveVisible,
		unseenNewCount,
	]);

	const jumpToFirstUnread = useCallback(() => {
		if (!firstUnreadID) {
			return;
		}
		followLatestRef.current = false;
		setUnreadAboveDismissed(true);
		setUnreadAboveVisible(false);
		setPendingFocusID(firstUnreadID);
	}, [firstUnreadID]);

	// 第一条未读还在下面时先停在那里，再点才到底；已经看到或在上面就直接到底，向下的按钮不会往上跳。
	const jumpToUnreadOrBottom = useCallback(() => {
		const container = scrollContainerRef.current;
		const target = firstUnreadID ? messageRefs.current[firstUnreadID] : null;
		if (container && target) {
			const top = () => layoutTop(target, container) - UNREAD_MARGIN;
			const { scrollTop, scrollHeight, clientHeight } = container;
			if (top() > scrollTop + 2 && top() < scrollHeight - clientHeight - 2) {
				moveTo(top, true);
				return;
			}
		}
		scrollToBottom(true, true);
	}, [firstUnreadID, moveTo, scrollToBottom]);

	return {
		scrollContainerRef,
		messageRefs,
		topSentinelRef,
		highlightedID,
		setPendingFocusID,
		jumpTo,
		scrollToBottom,
		showScrollBottom,
		handleScroll,
		pauseFollow,
		holdMessage,
		makeRoom,
		animateInIds,
		unreadDividerAfterID,
		unseenNewCount,
		unseenMentionIDs,
		unseenMentionCount,
		jumpToNextMention,
		unreadAboveCount,
		jumpToFirstUnread,
		jumpToUnreadOrBottom,
	};
}

import {
	createContext,
	type ReactNode,
	type RefObject,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
} from "react";
import { createTimelineMotion, type TimelineMotion } from "../lib/timeline-motion";
import type { LakeWave } from "../ui/lake/lake-wave";

/** 在湖面上落一滴，坐标是屏幕坐标。 */
export type LakeDrop = LakeWave["drop"];

const LakeDropContext = createContext<LakeDrop>(() => {});

/** 让聊天区里的动作都能在背景上荡开水波。 */
export function LakeDropProvider({ drop, children }: { drop: LakeDrop; children: ReactNode }) {
	return <LakeDropContext value={drop}>{children}</LakeDropContext>;
}

export function useLakeDrop() {
	return useContext(LakeDropContext);
}

/** 消息和输入框之间要互相知道的动作。 */
export interface ChatMotion {
	/** 左滑一条消息露出多少，松手传 0。 */
	swipe: TimelineMotion["swipe"];
	/** 消息从输入框飞出时收到通知，`x` 是屏幕坐标；返回取消函数。 */
	onLaunch: (listener: (x: number) => void) => () => void;
}

const ChatMotionContext = createContext<ChatMotion | null>(null);

export const ChatMotionProvider = ChatMotionContext.Provider;

/** 不在会话里（例如外观预览）时为 null。 */
export function useChatMotion() {
	return useContext(ChatMotionContext);
}

/**
 * 消息列表的动效。放在滚动逻辑之后调用：滚动位置先调好，旧位置才能接到新位置。
 *
 * @param changes - 会改变列表内容的值，变化后在绘制前重新量
 */
export function useTimelineMotion(
	viewportRef: RefObject<HTMLElement | null>,
	changes: readonly unknown[],
): ChatMotion {
	const drop = useLakeDrop();
	const motion = useRef<TimelineMotion | null>(null);
	const listeners = useRef(new Set<(x: number) => void>());

	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在列表内容变化时重新量
	useLayoutEffect(() => motion.current?.sync(), changes);

	useLayoutEffect(() => {
		const viewport = viewportRef.current;
		const content = viewport?.querySelector<HTMLElement>("[data-chat-timeline]");
		if (!viewport || !content || typeof ResizeObserver === "undefined") return;
		const timeline = createTimelineMotion({
			viewport,
			content,
			composer: () =>
				viewport
					.closest("[data-chat-panel]")
					?.querySelector("[data-chat-composer] [role=textbox]")
					?.getBoundingClientRect() ?? null,
			drop,
			onLaunch: (x) => {
				for (const listener of listeners.current) listener(x);
			},
		});
		motion.current = timeline;
		return () => {
			motion.current = null;
			timeline.dispose();
		};
	}, [viewportRef, drop]);

	useEffect(() => motion.current?.watch(), []);

	return useMemo(
		() => ({
			swipe: (article, distance) => motion.current?.swipe(article, distance),
			onLaunch(listener) {
				listeners.current.add(listener);
				return () => listeners.current.delete(listener);
			},
		}),
		[],
	);
}

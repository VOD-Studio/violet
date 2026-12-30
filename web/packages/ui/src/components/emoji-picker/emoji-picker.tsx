"use client";

import { cn } from "cn";
import { LayoutGridIcon } from "lucide-react";
import { AnimatePresence, type AnimationPlaybackControls, animate } from "motion/react";
import { useCallbackRef, useComposedRefs } from "radix-ui/internal";
import {
	type KeyboardEvent,
	useCallback,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { reducedMotion } from "../../lib/reduced-motion";
import { Skeleton } from "../skeleton";
import { WaterButton } from "../water-button";
import { WaterSearch } from "../water-search";
import { EmojiOverview } from "./emoji-overview";
import { EmojiCells, type EmojiCellsContext, EmojiSection } from "./emoji-section";
import { EmojiTabs, keepFocus } from "./emoji-tabs";
import { COLUMNS, type EmojiCell, layoutGroups, nextEmojiCell, searchEmojis } from "./navigation";
import type { EmojiPickerItem, EmojiPickerPanelProps } from "./types";

const SEARCH_LIMIT = 48;
/** 打开时先画出来的行数，盖得住第一屏。 */
const FIRST_ROWS = 10;
/** 一组的标题离列表顶端多近时算是正在看这组，单位 px。 */
const SPY_OFFSET = 40;
const NAVIGATION_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];

/** 所有分组连成一条长列表的表情面板；浮层开关、插入与最近记录由宿主管理。 */
export function EmojiPickerPanel({
	groups,
	onSelect,
	allowSelected = false,
	status = "ready",
	errorMessage = "请检查网络连接后重新加载。",
	onRetry,
	className,
	ref,
	...props
}: EmojiPickerPanelProps) {
	const listId = useId();
	const root = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const composedRef = useComposedRefs(root, ref);
	const blocks = useRef(new Map<string, HTMLDivElement>());
	const buttons = useRef(new Map<string, HTMLButtonElement>());
	const flight = useRef<AnimationPlaybackControls | null>(null);
	const [picked, setPicked] = useState<string | null>(null);
	const [active, setActive] = useState<string | null>(null);
	const [query, setQuery] = useState("");
	const [overview, setOverview] = useState(false);
	const moved = useRef(false);

	const layout = useMemo(() => layoutGroups(groups), [groups]);
	const words = query.trim();
	const results = useMemo<EmojiCell[] | null>(() => {
		if (!words) return null;
		return searchEmojis(groups, words, SEARCH_LIMIT).map((item, index) => ({
			key: item.id,
			item,
			row: Math.floor(index / COLUMNS.small),
			column: index % COLUMNS.small,
			columns: COLUMNS.small,
		}));
	}, [groups, words]);
	const cells = useMemo(
		() => results ?? [...layout.values()].flatMap((grids) => grids.flatMap((g) => g.cells)),
		[layout, results],
	);
	// 从没用过表情的人，打开时落在第一个有内容的组
	const first = groups.find((group) => group.sections.some((entry) => entry.items.length > 0));
	const current =
		picked !== null && layout.has(picked) ? picked : (first?.id ?? groups[0]?.id ?? "");
	const activeKey =
		active !== null && cells.some((cell) => cell.key === active)
			? active
			: (cells[0]?.key ?? null);

	const select = useCallbackRef((item: EmojiPickerItem, element: HTMLElement) => {
		if (!reducedMotion(element)) {
			// 按下去弹一下；从 1 出发回到 1，靠初速度鼓起来
			animate(
				element,
				{ scale: [1, 1] },
				{ type: "spring", stiffness: 420, damping: 13, velocity: 9 },
			);
		}
		onSelect(item, element);
	});
	const context = useMemo<EmojiCellsContext>(
		() => ({ allowSelected, buttons: buttons.current, onFocus: setActive, onSelect: select }),
		[allowSelected, select],
	);

	const land = useCallback(() => {
		flight.current?.stop();
		flight.current = null;
	}, []);
	const jump = (id: string) => {
		setOverview(false);
		setPicked(id);
		const view = list.current;
		const block = blocks.current.get(id);
		land();
		if (!view || !block) return;
		const target = Math.min(
			block.offsetTop,
			Math.max(0, view.scrollHeight - view.clientHeight),
		);
		if (reducedMotion(view)) {
			view.scrollTop = target;
			return;
		}
		flight.current = animate(view.scrollTop, target, {
			type: "spring",
			stiffness: 210,
			damping: 29,
			onUpdate: (value) => {
				view.scrollTop = value;
			},
			onComplete: () => {
				flight.current = null;
			},
		});
	};
	const follow = () => {
		const view = list.current;
		// 点标签滚过去的途中，水滴已经在目的地等着了
		if (!view || flight.current) return;
		let id = groups[0]?.id ?? "";
		for (const group of groups) {
			const block = blocks.current.get(group.id);
			if (block && block.offsetTop <= view.scrollTop + SPY_OFFSET) id = group.id;
		}
		if (id !== current) setPicked(id);
	};

	const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
		const index = cells.findIndex((cell) => buttons.current.get(cell.key) === event.target);
		if (index < 0 || !NAVIGATION_KEYS.includes(event.key)) return;
		event.preventDefault();
		land();
		moved.current = true;
		setActive(cells[nextEmojiCell(cells, index, event.key)].key);
	};
	// 目标格子可能刚刚才画出来，等它在页面上了再移焦点
	useLayoutEffect(() => {
		if (!moved.current || activeKey === null) return;
		moved.current = false;
		const button = buttons.current.get(activeKey);
		button?.focus({ preventScroll: true });
		button?.scrollIntoView?.({ block: "nearest" });
	}, [activeKey]);

	const ready = status === "ready";
	return (
		<div
			{...props}
			ref={composedRef}
			className={cn("v-emoji-picker", className)}
			data-slot="emoji-picker-panel"
		>
			<div className="v-emoji-picker__head">
				<WaterSearch
					value={query}
					onValueChange={(value) => {
						setQuery(value);
						setOverview(false);
					}}
					placeholder="搜表情"
					aria-label="搜表情"
					className="v-emoji-picker__search"
				/>
				<WaterButton
					iconOnly
					variant="ghost"
					aria-label="看全部分组"
					aria-pressed={overview}
					disabled={!ready || words !== ""}
					onMouseDown={keepFocus}
					onClick={() => setOverview((open) => !open)}
				>
					<LayoutGridIcon aria-hidden="true" />
				</WaterButton>
			</div>
			{!ready && (
				<EmojiPanelState status={status} errorMessage={errorMessage} onRetry={onRetry} />
			)}
			{ready && (
				<EmojiTabs
					groups={groups}
					current={current}
					onJump={jump}
					listId={listId}
					hidden={results !== null}
				/>
			)}
			{ready && (
				<div
					ref={list}
					id={listId}
					role="group"
					aria-label="表情"
					className="v-emoji-picker__list"
					hidden={results !== null}
					onScroll={follow}
					onWheel={land}
					onTouchMove={land}
					onKeyDown={navigate}
				>
					{groups.map((group) => (
						<div
							key={group.id}
							ref={(element) => {
								if (element) blocks.current.set(group.id, element);
								else blocks.current.delete(group.id);
							}}
						>
							{layout.get(group.id)?.map((grid) => (
								<EmojiSection
									key={grid.key}
									grid={grid}
									eager={grid.start < FIRST_ROWS}
									activeKey={
										grid.cells.some((cell) => cell.key === activeKey)
											? activeKey
											: null
									}
									cells={context}
								/>
							))}
						</div>
					))}
				</div>
			)}
			{ready && results && (
				<div
					role="group"
					aria-label="搜到的表情"
					className="v-emoji-picker__results"
					onKeyDown={navigate}
				>
					{results.length > 0 ? (
						<EmojiCells
							density="small"
							rows={Math.ceil(results.length / COLUMNS.small)}
							items={results}
							activeKey={activeKey}
							cells={context}
						/>
					) : (
						<p className="v-emoji-picker__empty" role="status">
							没有叫这个的，换个词试试
						</p>
					)}
				</div>
			)}
			<AnimatePresence>
				{overview && ready && (
					<EmojiOverview
						groups={groups}
						still={root.current !== null && reducedMotion(root.current)}
						onPick={jump}
					/>
				)}
			</AnimatePresence>
		</div>
	);
}

type EmojiPanelStateProps = Pick<EmojiPickerPanelProps, "status" | "errorMessage" | "onRetry">;

function EmojiPanelState({ status, errorMessage, onRetry }: EmojiPanelStateProps) {
	if (status === "loading") {
		return (
			<div className="v-emoji-picker__loading" role="status" aria-label="正在加载表情">
				<div className="v-emoji-picker__items" data-density="small" aria-hidden="true">
					{Array.from({ length: 48 }, (_, index) => (
						<Skeleton className="v-emoji-picker__skeleton" key={index} />
					))}
				</div>
			</div>
		);
	}
	return (
		<div className="v-emoji-picker__empty" role="alert">
			<b>表情没有加载出来</b>
			<span>{errorMessage}</span>
			{onRetry && (
				<WaterButton size="sm" variant="ghost" onClick={onRetry}>
					重新加载
				</WaterButton>
			)}
		</div>
	);
}

import { useDebouncedValue } from "@shared/hooks/use-debounced-value";
import { iconProps, WaterButton } from "@violet/ui";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMessageSearch } from "../api/message-tools";
import { highlightMatches } from "../lib/search-highlight";
import { WaterDots } from "./lake/WaterDots";

export interface ConversationMessageSearchProps {
	conversationID: string;
	/** 已经显示出来多少条，往前翻出更早的消息后重新描色。 */
	loadedCount: number;
	/** 跳到这条消息，没显示出来的由调用方往前加载。 */
	onSelect: (id: string) => void;
	onClose: () => void;
}

/** 从搜索按钮展开的小条：在全部历史里找，边输边跳到最近的一条，上下翻。 */
export function ConversationMessageSearch({
	conversationID,
	loadedCount,
	onSelect,
	onClose,
}: ConversationMessageSearchProps) {
	const [query, setQuery] = useState("");
	const [currentID, setCurrentID] = useState<string | null>(null);
	/** 正在取更早的结果，取到后接着往前跳。 */
	const reaching = useRef(false);
	const input = useRef<HTMLInputElement>(null);
	const still = useReducedMotion();
	useLayoutEffect(() => input.current?.focus({ preventScroll: true }), []);

	const typed = query.trim();
	const term = useDebouncedValue(typed, 250);
	const found = useMessageSearch(conversationID, { q: term });
	const { hasNextPage, isFetchingNextPage, isError } = found;
	/** 从新到旧。 */
	const matches = useMemo(
		() => found.messages.filter(({ is_deleted }) => !is_deleted).map(({ id }) => id),
		[found.messages],
	);
	const waiting = typed !== term || (term !== "" && found.isPending);
	const index = currentID ? matches.indexOf(currentID) : -1;

	const go = (id: string | undefined) => {
		if (!id) return;
		setCurrentID(id);
		onSelect(id);
	};
	const older = () => {
		if (isError) void found.refetch();
		else if (index + 1 < matches.length) go(matches[index + 1]);
		else if (hasNextPage) {
			reaching.current = true;
			void found.fetchNextPage();
		} else go(matches[0]);
	};
	const newer = () => go(matches[index > 0 ? index - 1 : matches.length - 1]);
	const search = (value: string) => {
		setQuery(value);
		reaching.current = false;
	};

	const goRef = useRef(go);
	goRef.current = go;
	// 换了关键字，结果一到就回到最近的一条
	const settledTerm = waiting || isError ? null : term;
	const latest = useRef({ matches, index });
	latest.current = { matches, index };
	useEffect(() => {
		if (settledTerm === null) return;
		setCurrentID(null);
		goRef.current(latest.current.matches[0]);
	}, [settledTerm]);
	useEffect(() => {
		if (isFetchingNextPage || !reaching.current) return;
		const next = matches[latest.current.index + 1];
		if (!next) return;
		reaching.current = false;
		goRef.current(next);
	}, [matches, isFetchingNextPage]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: 往前翻出命中的消息后要再描一遍
	useEffect(
		() => highlightMatches(term.toLocaleLowerCase(), matches),
		[term, matches, loadedCount],
	);

	const handleKeyDown = (event: KeyboardEvent) => {
		if (event.key === "Escape") onClose();
		else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
			if (event.shiftKey) newer();
			else older();
		} else return;
		event.preventDefault();
		event.stopPropagation();
	};
	const status = !typed
		? ""
		: isError
			? "没查到"
			: matches.length === 0
				? "没有"
				: `${Math.max(0, index) + 1} / ${matches.length}${hasNextPage ? "+" : ""}`;
	const idle = waiting || isError || matches.length === 0;

	return (
		<motion.search
			aria-label="搜索消息"
			initial={{ clipPath: FOLDED, opacity: still ? 0 : 1 }}
			animate={{ clipPath: OPEN, opacity: 1 }}
			exit={{ clipPath: FOLDED, opacity: 0, transition: CLOSING }}
			transition={{ type: "spring", stiffness: 260, damping: 30 }}
			className="absolute top-1/2 right-15 z-2 flex h-10.5 w-[calc(100%-4.5rem)] -translate-y-1/2 items-center gap-0.5 rounded-full bg-(--lake-bubble) ps-4 md:right-17 md:w-[min(27.5rem,calc(100%-18rem))]"
		>
			<Search {...iconProps(20, "shrink-0 text-muted-foreground")} />
			<input
				ref={input}
				type="text"
				aria-label="搜索这个会话"
				placeholder="搜索这个会话"
				maxLength={100}
				value={query}
				onChange={(event) => search(event.target.value)}
				onKeyDown={handleKeyDown}
				className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-base text-foreground outline-none placeholder:text-muted-foreground md:text-[15px]"
			/>
			<span
				role="status"
				className="flex shrink-0 items-center px-1 text-[13px] tabular-nums text-muted-foreground"
			>
				{!isError && (waiting || isFetchingNextPage) ? <WaterDots /> : status}
			</span>
			<SearchButton
				label={isError ? "再查一次" : "上一条"}
				disabled={!isError && (idle || isFetchingNextPage)}
				onClick={older}
			>
				<ChevronUp {...iconProps(20)} />
			</SearchButton>
			<SearchButton label="下一条" disabled={idle} onClick={newer}>
				<ChevronDown {...iconProps(20)} />
			</SearchButton>
			<SearchButton label="关闭消息搜索" onClick={onClose}>
				<X {...iconProps(20)} />
			</SearchButton>
		</motion.search>
	);
}

const OPEN = "inset(0 0 0 0% round 21px)";
const FOLDED = "inset(0 0 0 90% round 21px)";
const CLOSING = {
	type: "spring",
	stiffness: 340,
	damping: 36,
	opacity: { duration: 0.16 },
} as const;

interface SearchButtonProps {
	label: string;
	disabled?: boolean;
	onClick: () => void;
	children: React.ReactNode;
}

function SearchButton({ label, disabled, onClick, children }: SearchButtonProps) {
	return (
		<WaterButton
			iconOnly
			variant="ghost"
			aria-label={label}
			title={label}
			disabled={disabled}
			onClick={onClick}
			className="h-10.5 w-9 shrink-0"
		>
			{children}
		</WaterButton>
	);
}

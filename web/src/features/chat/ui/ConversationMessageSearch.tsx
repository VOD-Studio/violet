import { stripPlaceholdersForPreview } from "@shared/ui/rich-text-input/use-rich-text-input";
import { iconProps, WaterButton } from "@violet/ui";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { highlightMatches } from "../lib/search-highlight";
import type { ChatMessage } from "../model/types";
import { WaterDots } from "./lake/WaterDots";

/** 文件消息连同文件名一起匹配。 */
function searchText(message: ChatMessage) {
	return [
		message.type === "file" ? message.media?.[0]?.name : undefined,
		stripPlaceholdersForPreview(message.content ?? "", message.mentions),
	]
		.filter(Boolean)
		.join(" ")
		.toLocaleLowerCase();
}

/** 只在已加载的消息里找，更早的由调用方加载。 */
export interface ConversationMessageSearchProps {
	messages: ChatMessage[];
	hasNextPage: boolean;
	loading: boolean;
	onLoadMore: () => void;
	/** 跳到这条消息。 */
	onSelect: (id: string) => void;
	onClose: () => void;
}

/** 从搜索按钮展开的小条：边输边跳到最近的一条，上下翻，翻到头再往前加载。 */
export function ConversationMessageSearch({
	messages,
	hasNextPage,
	loading,
	onLoadMore,
	onSelect,
	onClose,
}: ConversationMessageSearchProps) {
	const [query, setQuery] = useState("");
	const [currentID, setCurrentID] = useState<string | null>(null);
	/** 正在等更早的消息，加载完接着往前跳。 */
	const reaching = useRef(false);
	const input = useRef<HTMLInputElement>(null);
	const still = useReducedMotion();
	useLayoutEffect(() => input.current?.focus({ preventScroll: true }), []);

	const term = query.trim().toLocaleLowerCase();
	/** 从新到旧。 */
	const matches = useMemo(
		() =>
			term
				? messages
						.filter(
							(message) => !message.is_deleted && searchText(message).includes(term),
						)
						.map((message) => message.id)
						.reverse()
				: [],
		[messages, term],
	);
	const index = currentID ? matches.indexOf(currentID) : -1;

	const go = (id: string | undefined) => {
		if (!id) return;
		setCurrentID(id);
		onSelect(id);
	};
	const older = () => {
		if (index + 1 < matches.length) go(matches[index + 1]);
		else if (term && hasNextPage) {
			reaching.current = true;
			onLoadMore();
		} else go(matches[0]);
	};
	const newer = () => go(matches[index > 0 ? index - 1 : matches.length - 1]);
	const search = (value: string) => {
		setQuery(value);
		reaching.current = false;
	};

	const goRef = useRef(go);
	goRef.current = go;
	const latest = useRef({ matches, index });
	latest.current = { matches, index };
	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在换了关键字时回到最近的一条
	useEffect(() => {
		setCurrentID(null);
		goRef.current(latest.current.matches[0]);
	}, [term]);
	useEffect(() => {
		if (loading || !reaching.current) return;
		const next = matches[latest.current.index + 1];
		if (!next) return;
		reaching.current = false;
		goRef.current(next);
	}, [matches, loading]);
	useEffect(() => highlightMatches(term, matches), [term, matches]);

	const handleKeyDown = (event: KeyboardEvent) => {
		if (event.key === "Escape") onClose();
		else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
			if (event.shiftKey) newer();
			else older();
		} else return;
		event.preventDefault();
		event.stopPropagation();
	};
	const status = !term
		? ""
		: matches.length === 0
			? hasNextPage
				? "这一段没有"
				: "没有"
			: `${Math.max(0, index) + 1} / ${matches.length}${hasNextPage ? "+" : ""}`;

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
				value={query}
				onChange={(event) => search(event.target.value)}
				onKeyDown={handleKeyDown}
				className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-base text-foreground outline-none placeholder:text-muted-foreground md:text-[15px]"
			/>
			<span
				role="status"
				className="flex shrink-0 items-center px-1 text-[13px] tabular-nums text-muted-foreground"
			>
				{loading && reaching.current ? <WaterDots /> : status}
			</span>
			<SearchButton
				label={matches.length === 0 && hasNextPage ? "往前找" : "上一条"}
				disabled={!term || loading || (matches.length === 0 && !hasNextPage)}
				onClick={older}
			>
				<ChevronUp {...iconProps(20)} />
			</SearchButton>
			<SearchButton label="下一条" disabled={matches.length === 0} onClick={newer}>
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

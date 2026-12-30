import { formatDateTime } from "@shared/lib/date";
import { Popover, PopoverContent, PopoverTrigger } from "@violet/ui";
import { cn } from "cn";
import {
	createContext,
	type ReactNode,
	type RefObject,
	use,
	useLayoutEffect,
	useMemo,
	useRef,
} from "react";
import { useChatReadPositions } from "../api/queries";
import { readerMarkers, readersOf } from "../model/read-positions";
import type { ChatMessage, ChatReadPosition, ChatUser } from "../model/types";
import { ChatAvatar } from "./ChatAvatar";
import { LAKE_TINT_ROOT } from "./lake/lake-tint";

/** 头像在消息流里的位置，按内容坐标记，滚动不影响。 */
interface Spot {
	x: number;
	y: number;
}

interface MessageReaders {
	positions: readonly ChatReadPosition[];
	markers: ReadonlyMap<string, ChatReadPosition[]>;
	/** 每个读者的头像上次停在哪里，挪到新位置时从那里滑过来。 */
	spots: Map<string, Spot>;
}

const NOBODY: readonly ChatReadPosition[] = [];
const MessageReadersContext = createContext<MessageReaders>({
	positions: NOBODY,
	markers: new Map(),
	spots: new Map(),
});

/** 会话里每个人读到了哪里，供消息旁的头像与菜单使用。 */
export function MessageReadersProvider({
	conversationID,
	currentUserID,
	messages,
	children,
}: {
	conversationID: string;
	currentUserID: string;
	messages: readonly ChatMessage[];
	children: ReactNode;
}) {
	const { data: positions = NOBODY } = useChatReadPositions(conversationID);
	const spots = useRef(new Map<string, Spot>());
	const value = useMemo(
		() => ({
			positions,
			markers: readerMarkers(messages, positions, currentUserID),
			spots: spots.current,
		}),
		[messages, positions, currentUserID],
	);
	return <MessageReadersContext value={value}>{children}</MessageReadersContext>;
}

/** 读过这条消息的其他成员。 */
function useMessageReaders(message: ChatMessage): ChatReadPosition[] {
	const { positions } = use(MessageReadersContext);
	return useMemo(() => readersOf(message, positions), [message, positions]);
}

/** 菜单里的已读说明。 */
export function MessageReadLabel({
	message,
	kind,
}: {
	message: ChatMessage;
	kind: "direct" | "group";
}) {
	const count = useMessageReaders(message).length;
	return kind === "group" ? `${count} 人读过` : count > 0 ? "已读" : "未读";
}

function ReaderMark({ user }: { user: ChatUser }) {
	const { spots } = use(MessageReadersContext);
	const ref = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => {
		const element = ref.current;
		const list = element?.closest<HTMLElement>(`[${LAKE_TINT_ROOT}]`);
		if (!element || !list) return;
		const box = element.getBoundingClientRect();
		const frame = list.getBoundingClientRect();
		const spot = { x: box.left - frame.left, y: box.top - frame.top + list.scrollTop };
		const from = spots.get(user.id);
		spots.set(user.id, spot);
		if (!from || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
		const x = from.x - spot.x;
		const y = from.y - spot.y;
		// 隔得太远（翻到很早的历史、换了会话）就不飞过去
		if ((!x && !y) || Math.hypot(x, y) > list.clientHeight) return;
		element.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], {
			duration: 420,
			easing: "cubic-bezier(0.2, 0.9, 0.25, 1)",
		});
	}, [spots, user.id]);
	return (
		<span
			ref={ref}
			className="-ml-1.75 rounded-full ring-2 ring-(--lake) first:ml-0"
			data-chat-reader={user.id}
		>
			<ChatAvatar className="size-4.5 text-[10px]" linked={false} user={user} />
		</span>
	);
}

/** 停在这条消息旁的读者头像，点开看这条消息的已读名单。 */
export interface MessageReaderMarksProps {
	message: ChatMessage;
	/** 点名单里的名字时追加提及。 */
	onMention?: (user: ChatUser) => void;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 旁边没有头像时名单由消息菜单打开，关闭后焦点交还给它。 */
	returnFocusRef: RefObject<HTMLButtonElement | null>;
}

export function MessageReaderMarks({
	message,
	onMention,
	open,
	onOpenChange,
	returnFocusRef,
}: MessageReaderMarksProps) {
	const { markers } = use(MessageReadersContext);
	const here = markers.get(message.id) ?? NOBODY;
	const readers = useMessageReaders(message);
	const mentioning = useRef(false);
	const hidden = here.length === 0;
	return (
		<Popover onOpenChange={onOpenChange} open={open}>
			<PopoverTrigger asChild>
				<button
					aria-hidden={hidden || undefined}
					aria-label={`${here
						.slice(0, 3)
						.map((position) => position.user.display_name)
						.join("、")}${here.length > 3 ? `等 ${here.length} 人` : ""}读到这里`}
					className={cn(
						"relative flex h-6.5 items-center rounded-full px-px text-xs font-semibold text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-2",
						hidden && "pointer-events-none invisible absolute right-0 bottom-0 w-px",
					)}
					data-chat-reader-marks=""
					tabIndex={hidden ? -1 : undefined}
					type="button"
				>
					{here.slice(0, 3).map((position) => (
						<ReaderMark key={position.user.id} user={position.user} />
					))}
					{here.length > 3 && <span className="ml-1">+{here.length - 3}</span>}
				</button>
			</PopoverTrigger>
			<PopoverContent
				aria-label="已读成员"
				align="end"
				className="chat-lake w-60 min-w-0 rounded-3xl border-0 p-2 shadow-soft"
				onCloseAutoFocus={(event) => {
					if (mentioning.current) {
						// 提及时输入框已获得焦点，不能再把焦点抢回来
						event.preventDefault();
						mentioning.current = false;
					} else if (hidden) {
						event.preventDefault();
						const active = document.activeElement;
						if (
							!active ||
							active === document.body ||
							(event.target instanceof HTMLElement && event.target.contains(active))
						) {
							returnFocusRef.current?.focus({ preventScroll: true });
						}
					}
				}}
			>
				<p className="px-2 pt-1 pb-1.5 text-sm font-semibold text-foreground">
					{readers.length > 0 ? `${readers.length} 人读过` : "还没有人读到"}
				</p>
				<ul className="max-h-60 overflow-y-auto">
					{readers.map(({ user, read_at }) => (
						<li
							className="flex items-center gap-2.5 rounded-2xl px-2 py-1.5"
							key={user.id}
						>
							<ChatAvatar className="size-8 shrink-0" user={user} />
							<div className="min-w-0 flex-1">
								<button
									aria-label={`提及 ${user.display_name}`}
									className="block max-w-full rounded text-left text-sm font-medium wrap-anywhere text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
									disabled={!onMention}
									onClick={() => {
										mentioning.current = true;
										onOpenChange(false);
										onMention?.(user);
									}}
									type="button"
								>
									{user.display_name}
								</button>
								{read_at && (
									<span className="block text-xs text-muted-foreground">
										{formatDateTime(read_at, "long-minute")}
									</span>
								)}
							</div>
						</li>
					))}
				</ul>
			</PopoverContent>
		</Popover>
	);
}

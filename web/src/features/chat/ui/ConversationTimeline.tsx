import { formatDate, formatDateTime, formatTime } from "@shared/lib/date";
import { Fragment, type ReactNode, type RefObject, useEffect, useMemo, useRef } from "react";
import { useChatMotion, useLakeDrop } from "../hooks/use-chat-motion";
import { useChatAppearance } from "../hooks/useChatAppearance";
import { isSilentBotReply } from "../lib/bot-process";
import type { ChatMessage, ChatUser } from "../model/types";
import { ChatAvatar } from "./ChatAvatar";
import { BubbleSkin } from "./lake/LakeBubble";
import { MessageNote, type MessageNoteProps } from "./MessageNote";

type TimelineUnit =
	/** `date` 有值时先写日期再写时间。 */
	| { kind: "time"; date?: string; time: string; id: string }
	| { kind: "unread-divider"; time?: string; id: string }
	/** 系统消息，以及撤回或删除后留下的一行说明。 */
	| { kind: "note"; message: ChatMessage }
	| { kind: "group"; key: string; messages: ChatMessage[] };

/** 隔这么久没人说话，或者离上次写时间已经这么久，就再写一次时间。 */
const TIME_AFTER_SILENCE_MS = 30 * 60_000;
const TIME_EVERY_MS = 60 * 60_000;
/** 同一个人隔这么久再说话另起一组。 */
const GROUP_GAP_MS = 5 * 60_000;
/** 连在一起的气泡最多这么多条，再多就断开一点，免得糊成一大块。 */
const BLOCK_SIZE = 5;

/** 消息在同一个人连着说的几条里的位置。 */
export interface MessagePlace {
	/** 组里第一条，显示名字。 */
	first: boolean;
	/** 相连的几条里最后一条，靠发送者的一角收小。 */
	last: boolean;
	/** 与上一条同组但不相连。 */
	startsBlock: boolean;
	/** 上一条就是它在回的那条。 */
	answersAbove: boolean;
}

const messageKey = (message: ChatMessage) => message.client_message_id ?? message.id;

/** 组里的消息增减、换序后沿用原来的 key，否则整组气泡会重建，图片要重新加载。 */
function keepGroupKeys(units: TimelineUnit[], previous: Map<string, string>) {
	const next = new Map<string, string>();
	const used = new Set<string>();
	for (const unit of units) {
		if (unit.kind !== "group") continue;
		const members = unit.messages.map(messageKey);
		unit.key =
			members
				.map((member) => previous.get(member))
				.find((key) => key !== undefined && !used.has(key)) ??
			members.find((member) => !used.has(member)) ??
			unit.key;
		// 消息挪走后原来那组仍用着它的 key，重名会让 React 把旧气泡留在页面上
		while (used.has(unit.key)) unit.key += "'";
		used.add(unit.key);
		for (const member of members) next.set(member, unit.key);
	}
	return next;
}

interface ConversationTimelineProps {
	messages: ChatMessage[];
	currentUserID: string;
	/** 在该消息 ID 之后插入「以下为新消息」分隔线；"__start__" 表示插在首条消息之前。 */
	unreadDividerAfterID?: string | null;
	renderMessage: (message: ChatMessage, place: MessagePlace) => ReactNode;
	/** 对方的头像，省略时点了去个人主页。 */
	renderAvatar?: (user: ChatUser, className: string) => ReactNode;
	/** 说明行不经过 `renderMessage`，跳转时也要找得到。 */
	registerNode?: MessageNoteProps["registerNode"];
	onReedit?: MessageNoteProps["onReedit"];
}

/** 时间、未读分隔线和说明行打断连续消息；只在接收侧保留一枚组头像。 */
export function ConversationTimeline({
	messages,
	currentUserID,
	unreadDividerAfterID = null,
	renderMessage,
	renderAvatar,
	registerNode,
	onReedit,
}: ConversationTimelineProps) {
	const groupKeys = useRef(new Map<string, string>());
	/** 分隔线到过的位置。它挪走后这里仍然断开：两组并成一组会让后一组重建，正在播的视频从头开始。 */
	const splits = useRef(new Set<string>());
	const units = useMemo(() => {
		const result: TimelineUnit[] = [];
		let day = "";
		let group: Extract<TimelineUnit, { kind: "group" }> | null = null;
		let dividerPlaced = false;
		if (unreadDividerAfterID) splits.current.add(unreadDividerAfterID);
		let lastAt = Number.NaN;
		let writtenAt = Number.NaN;

		if (unreadDividerAfterID === "__start__" && messages.length > 0) {
			result.push({ kind: "unread-divider", id: "unread-divider-start" });
			dividerPlaced = true;
		}

		for (let i = 0; i < messages.length; i++) {
			const message = messages[i];
			const at = Date.parse(message.created_at);
			const currentDay = new Date(message.created_at).toDateString();
			if (currentDay !== day) {
				if (!isSilentBotReply(message)) {
					day = currentDay;
					group = null;
					lastAt = at;
					writtenAt = at;
					result.push({
						kind: "time",
						date: message.created_at,
						time: message.created_at,
						id: day,
					});
				}
			}
			if (isSilentBotReply(message)) {
				// 不占位置；未读位置可能正好停在它上面，后面照常判断
			} else if (message.type === "system" || message.is_deleted) {
				group = null;
				result.push({ kind: "note", message });
			} else {
				if (at - lastAt > TIME_AFTER_SILENCE_MS || at - writtenAt >= TIME_EVERY_MS) {
					writtenAt = at;
					group = null;
					const above = result.at(-1);
					if (above?.kind === "unread-divider") above.time = message.created_at;
					else {
						result.push({
							kind: "time",
							time: message.created_at,
							id: `time-${messageKey(message)}`,
						});
					}
				}
				lastAt = at;
				const previous = group?.messages.at(-1);
				if (
					previous &&
					// 灵伴的每条回复各有一行过程，不并在一起
					!message.sender.is_bot &&
					previous.sender.id === message.sender.id &&
					at - Date.parse(previous.created_at) < GROUP_GAP_MS
				) {
					group?.messages.push(message);
				} else {
					group = { kind: "group", key: messageKey(message), messages: [message] };
					result.push(group);
				}
			}

			// 仅当分隔线之后确实还有消息时才插入，避免落到最底部变成空提示
			if (
				!dividerPlaced &&
				unreadDividerAfterID &&
				message.id === unreadDividerAfterID &&
				i < messages.length - 1
			) {
				result.push({ kind: "unread-divider", id: `unread-divider-${message.id}` });
				dividerPlaced = true;
			}
			if (splits.current.has(message.id)) group = null;
		}
		groupKeys.current = keepGroupKeys(result, groupKeys.current);
		return result;
	}, [messages, unreadDividerAfterID]);

	/** 紧跟在被回的那条后面的消息。 */
	const following = useMemo(() => {
		const ids = new Set<string>();
		let above: string | undefined;
		for (const message of messages) {
			if (isSilentBotReply(message)) continue;
			if (above !== undefined && message.reply_to?.id === above) ids.add(message.id);
			above = message.id;
		}
		return ids;
	}, [messages]);

	const today = new Date().toDateString();
	const yesterday = new Date();
	yesterday.setDate(yesterday.getDate() - 1);
	return (
		<>
			{units.map((unit) => {
				if (unit.kind === "unread-divider") {
					return (
						<div
							key={unit.id}
							data-chat-unread-divider=""
							className="mt-5 mb-2.5 text-center text-[13px] font-semibold text-(--lake-coral)"
						>
							{unit.time && `${formatTime(unit.time)}，`}以下是新消息
						</div>
					);
				}
				if (unit.kind === "time") {
					const day = unit.date && new Date(unit.date).toDateString();
					return (
						<div key={unit.id} className="mt-5 mb-2.5 flex justify-center first:mt-0">
							<span className="rounded-full bg-(--lake-bubble)/62 px-3.25 py-0.75 text-[13px] font-semibold tabular-nums text-muted-foreground">
								{unit.date &&
									`${
										day === today
											? "今天"
											: day === yesterday.toDateString()
												? "昨天"
												: formatDate(unit.date, "long-month-day")
									} `}
								<time
									dateTime={unit.time}
									title={formatDateTime(unit.time, "long-minute")}
								>
									{formatTime(unit.time)}
								</time>
							</span>
						</div>
					);
				}
				if (unit.kind === "note") {
					return (
						<MessageNote
							key={`note-${unit.message.id}`}
							message={unit.message}
							currentUserID={currentUserID}
							registerNode={registerNode}
							onReedit={onReedit}
						/>
					);
				}
				return (
					<MessageGroup
						key={unit.key}
						messages={unit.messages}
						mine={unit.messages[0].sender.id === currentUserID}
						following={following}
						renderMessage={renderMessage}
						renderAvatar={renderAvatar}
					/>
				);
			})}
		</>
	);
}

/** 自己换了气泡：最后一条压一下再弹回来，水面从它荡开。 */
function useSplashOnRecolor(group: RefObject<HTMLElement | null>, themeID: string, mine: boolean) {
	const motion = useChatMotion();
	const drop = useLakeDrop();
	const shown = useRef(themeID);
	useEffect(() => {
		if (shown.current === themeID) return;
		shown.current = themeID;
		const element = group.current;
		const groups = element
			?.closest("[data-chat-timeline]")
			?.querySelectorAll('[data-chat-group="mine"]');
		if (!mine || !element || groups?.[groups.length - 1] !== element) return;
		const article = [...element.querySelectorAll<HTMLElement>("article")].at(-1);
		if (!article) return;
		motion?.bump(article);
		const box = (
			article.querySelector("[data-chat-bubble]") ?? article
		).getBoundingClientRect();
		drop(box.left + 20, box.top + box.height / 2, 7);
	}, [group, themeID, mine, motion, drop]);
}

interface MessageGroupProps
	extends Pick<ConversationTimelineProps, "messages" | "renderMessage" | "renderAvatar"> {
	mine: boolean;
	/** 上一条就是它在回的那条的消息。 */
	following: ReadonlySet<string>;
}

/** 同一个人连着说的几条：相连的气泡之间有水颈，对方的头像停在最下面。 */
function MessageGroup({
	messages,
	mine,
	following,
	renderMessage,
	renderAvatar,
}: MessageGroupProps) {
	const ref = useRef<HTMLDivElement>(null);
	const { bubble_theme_id: themeID } = useChatAppearance(messages[0].sender.id);
	useSplashOnRecolor(ref, themeID, mine);
	return (
		<div
			ref={ref}
			className="relative mt-3.5 grid grid-cols-1 first:mt-0 [:not([data-chat-group])+&]:mt-0"
			data-chat-group={mine ? "mine" : "theirs"}
			style={{ gridTemplateRows: `repeat(${messages.length * 2}, auto)` }}
		>
			<BubbleSkin mine={mine} themeId={themeID} />
			{messages.map((message, index) => (
				<Fragment key={messageKey(message)}>
					{renderMessage(message, {
						first: index === 0,
						last: index === messages.length - 1 || (index + 1) % BLOCK_SIZE === 0,
						startsBlock: index > 0 && index % BLOCK_SIZE === 0,
						answersAbove: following.has(message.id),
					})}
				</Fragment>
			))}
			{!mine && (
				<div
					data-chat-group-avatar=""
					className="pointer-events-none absolute inset-y-0 left-0 row-start-1 -row-end-2 flex w-9 flex-col-reverse"
				>
					<div className="pointer-events-auto sticky top-0 bottom-[calc(var(--chat-dock,0px)+0.5rem)]">
						{renderAvatar?.(messages[0].sender, "size-9") || (
							<ChatAvatar user={messages[0].sender} className="size-9" />
						)}
					</div>
				</div>
			)}
		</div>
	);
}

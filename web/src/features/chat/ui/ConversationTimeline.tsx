import { formatDate } from "@shared/lib/date";
import { Fragment, type ReactNode, useMemo, useRef } from "react";
import { isSilentBotReply } from "../lib/bot-process";
import type { ChatMessage } from "../model/types";
import { ChatAvatar } from "./ChatAvatar";

type TimelineUnit =
	| { kind: "date"; date: string; id: string }
	| { kind: "unread-divider"; id: string }
	| { kind: "system"; message: ChatMessage }
	| { kind: "group"; key: string; messages: ChatMessage[] };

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
	renderMessage: (message: ChatMessage, first: boolean, last: boolean) => ReactNode;
}

/** 日期、未读分隔线和系统事件打断连续消息；只在接收侧保留一枚组头像。 */
export function ConversationTimeline({
	messages,
	currentUserID,
	unreadDividerAfterID = null,
	renderMessage,
}: ConversationTimelineProps) {
	const groupKeys = useRef(new Map<string, string>());
	const units = useMemo(() => {
		const result: TimelineUnit[] = [];
		let day = "";
		let group: Extract<TimelineUnit, { kind: "group" }> | null = null;
		let dividerPlaced = false;

		if (unreadDividerAfterID === "__start__" && messages.length > 0) {
			result.push({ kind: "unread-divider", id: "unread-divider-start" });
			dividerPlaced = true;
		}

		for (let i = 0; i < messages.length; i++) {
			const message = messages[i];
			const currentDay = new Date(message.created_at).toDateString();
			if (currentDay !== day) {
				day = currentDay;
				group = null;
				result.push({ kind: "date", date: message.created_at, id: day });
			}
			if (isSilentBotReply(message)) {
				// 不占位置；未读位置可能正好停在它上面，后面照常判断
			} else if (message.type === "system") {
				group = null;
				result.push({ kind: "system", message });
			} else {
				const previous = group?.messages.at(-1);
				if (
					previous &&
					previous.sender.id === message.sender.id &&
					Date.parse(message.created_at) - Date.parse(previous.created_at) < 5 * 60_000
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
				group = null;
				result.push({ kind: "unread-divider", id: `unread-divider-${message.id}` });
				dividerPlaced = true;
			}
		}
		groupKeys.current = keepGroupKeys(result, groupKeys.current);
		return result;
	}, [messages, unreadDividerAfterID]);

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
							className="flex items-center gap-3 py-2"
						>
							<span className="h-px flex-1 bg-primary/30" />
							<span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
								以下为新消息
							</span>
							<span className="h-px flex-1 bg-primary/30" />
						</div>
					);
				}
				if (unit.kind === "date") {
					const day = new Date(unit.date).toDateString();
					return (
						<div key={unit.id} className="flex justify-center py-2">
							<span className="rounded-full bg-card/85 px-2.5 py-0.5 text-xs text-muted-foreground">
								{day === today
									? "今天"
									: day === yesterday.toDateString()
										? "昨天"
										: formatDate(unit.date, "long-month-day")}
							</span>
						</div>
					);
				}
				if (unit.kind === "system") {
					return (
						<Fragment key={unit.message.id}>
							{renderMessage(unit.message, false, true)}
						</Fragment>
					);
				}
				const first = unit.messages[0];
				const mine = first.sender.id === currentUserID;
				return (
					<div
						key={unit.key}
						className="relative grid grid-cols-1"
						style={{ gridTemplateRows: `repeat(${unit.messages.length * 2}, auto)` }}
					>
						{unit.messages.map((message, index) => (
							<Fragment key={messageKey(message)}>
								{renderMessage(
									message,
									index === 0,
									index === unit.messages.length - 1,
								)}
							</Fragment>
						))}
						{!mine && (
							<div className="pointer-events-none absolute inset-y-0 left-0 row-start-1 -row-end-2 flex w-9 flex-col-reverse">
								<div className="pointer-events-auto sticky bottom-2 top-0">
									<ChatAvatar user={first.sender} className="size-9" />
								</div>
							</div>
						)}
					</div>
				);
			})}
		</>
	);
}

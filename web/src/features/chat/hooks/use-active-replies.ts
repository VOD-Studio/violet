import { useEffect, useState } from "react";
import { botDoing, botSteps } from "../lib/bot-process";
import type { ChatConversation, ChatMessage } from "../model/types";
import { replyDeadline } from "./use-bot-reply";

/** 灵伴正在这个会话里写的回复，太久没有动静的不算。 */
export function useActiveReplies({
	active_replies: replies,
}: Pick<ChatConversation, "active_replies">): ChatMessage[] {
	const [now, setNow] = useState(Date.now);
	const waiting = replies?.filter(({ bot_reply }) => replyDeadline(bot_reply) > now) ?? [];
	const next = Math.min(...waiting.map(({ bot_reply }) => replyDeadline(bot_reply)));
	useEffect(() => {
		if (!Number.isFinite(next)) return;
		const timer = window.setTimeout(
			() => setNow(Date.now()),
			Math.max(0, next - Date.now()) + 50,
		);
		return () => window.clearTimeout(timer);
	}, [next]);
	return waiting;
}

/** 一条正在写的回复眼下在做什么。 */
export const doingOf = ({ bot_reply, content }: ChatMessage) =>
	botDoing(botSteps(bot_reply, true), Boolean(content));

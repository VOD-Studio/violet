import { useEffect, useState } from "react";
import { isGroupKind } from "../lib/conversation";
import { formatTypingLabel } from "../lib/format-typing-label";
import { resolveOnline, useChatPresenceStore } from "../model/chat-presence-store";
import { useChatStreamStore } from "../model/chat-stream-store";
import { useChatTypingStore } from "../model/chat-typing-store";
import type { ChatConversation, ChatMember } from "../model/types";
import { WaterDots } from "./lake/WaterDots";

/** 更新在这段时间内完成就不提示，发完消息的例行同步不会让副标题闪一下。 */
const SYNCING_DELAY_MS = 800;

/** `value` 连续为真满 `delay` 毫秒后才为真，变假时立即为假。 */
function useSustained(value: boolean, delay: number) {
	const [sustained, setSustained] = useState(false);
	useEffect(() => {
		if (!value) {
			setSustained(false);
			return;
		}
		const timer = window.setTimeout(() => setSustained(true), delay);
		return () => window.clearTimeout(timer);
	}, [value, delay]);
	return value && sustained;
}

export interface ConversationStatusLineProps {
	conversation: ChatConversation;
	currentUserID: string;
	/** 当前有效成员，含机器人。 */
	members: ChatMember[];
	/** 当前会话消息正在拉取，持续一会儿仍没完成才显示「更新中」。 */
	syncing?: boolean;
}

/**
 * 会话头部副标题（类 Telegram）：连接/同步状态与对方输入状态优先就地展示，
 * 平常显示群在线人数、在场的灵伴或私信在线状态。
 */
export function ConversationStatusLine({
	conversation,
	currentUserID,
	members,
	syncing = false,
}: ConversationStatusLineProps) {
	const overrides = useChatPresenceStore((state) => state.overrides);
	const streamStatus = useChatStreamStore((state) => state.status);
	const typingByUser = useChatTypingStore((state) => state.typing[conversation.id]);
	const updating = useSustained(streamStatus === "syncing" || syncing, SYNCING_DELAY_MS);

	if (streamStatus === "connecting" || streamStatus === "reconnecting") {
		return (
			<p
				role="status"
				aria-live="polite"
				className="flex items-center gap-1.5 text-sm/5 text-muted-foreground"
			>
				<WaterDots />
				<span>连接中</span>
			</p>
		);
	}

	if (updating) {
		return (
			<p
				role="status"
				aria-live="polite"
				className="flex items-center gap-1.5 text-sm/5 text-muted-foreground"
			>
				<WaterDots />
				<span>更新中</span>
			</p>
		);
	}

	const typingNames = typingByUser
		? Object.keys(typingByUser)
				.map(
					(userID) =>
						members.find((member) => member.user.id === userID)?.user.display_name,
				)
				.filter((name): name is string => Boolean(name))
		: [];
	const typingLabel = formatTypingLabel(typingNames);
	if (typingLabel) {
		return (
			<p
				role="status"
				aria-live="polite"
				aria-atomic="true"
				className="flex items-center gap-1.5 text-sm/5 font-medium text-(--lake-deep)"
			>
				<WaterDots />
				<span className="truncate">{typingLabel}</span>
			</p>
		);
	}

	// 本页已建立聊天连接，自己必然在线；成员快照可能早于服务端登记连接。
	const isOnline = (member: ChatMember) =>
		!member.user.is_bot &&
		(member.user.id === currentUserID ||
			resolveOnline(overrides, member.user.id, member.online));
	const bots = members.filter((member) => member.user.is_bot);
	const peer = members.find((member) => member.user.id !== currentUserID);
	let status: string;
	if (conversation.removed) {
		status = "你已经不在这个房间";
	} else if (conversation.kind === "saved") {
		status = "只有你能看到";
	} else if (isGroupKind(conversation.kind)) {
		const present = botsPresent(bots);
		status = `${members.filter(isOnline).length} 人在线${present && `，${present}也在`}`;
	} else if (peer?.user.is_bot) {
		status = "一直都在";
	} else {
		status = peer && isOnline(peer) ? "在线" : "离线";
	}
	return <p className="truncate text-sm/5 text-muted-foreground">{status}</p>;
}

/** 一位灵伴写名字，多了只写人数。 */
function botsPresent(bots: ChatMember[]) {
	if (bots.length === 0) return "";
	return bots.length === 1 ? `${bots[0].user.display_name} ` : `${bots.length} 位灵伴`;
}

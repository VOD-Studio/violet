import { create } from "zustand";
import type { ChatDraftEventData } from "./types";

/** 对方站点没有给出有效期时的兜底。 */
const LIVE_REPLY_TTL_MS = 60_000;
/** 等消息列表显示出正式消息的余量，超过后不再显示草稿。 */
const SETTLE_TTL_MS = 5000;
/** 消息到达后多久内显示的气泡从头写出，之后再打开会话就直接显示全文。 */
const JUST_ARRIVED_MS = 3000;

/** 其他站点正在写的一条消息。 */
export interface LiveReply {
	/** 用作气泡的消息 ID 与 key，正式消息到达后沿用，气泡不会重建。 */
	id: string;
	senderID: string;
	rev: number;
	/** 过期或撤回后为空，不再显示。 */
	content: string;
	startedAt: string;
	updatedAt: string;
	/** 取代它的正式消息。 */
	messageID?: string;
}

interface ChatLiveRepliesState {
	/** conversationID -> 气泡 ID -> 草稿 */
	replies: Record<string, Record<string, LiveReply>>;
	/** 写入一次全文快照；乱序的旧快照和已经有正式消息的草稿会被忽略。 */
	receive: (data: ChatDraftEventData, occurredAt: string) => void;
	/** 正式消息已到达。 */
	settle: (
		conversationID: string,
		senderID: string,
		transactionID: string,
		messageID: string,
	) => void;
}

const timers = new Map<string, number>();
const arrivals = new Set<string>();

const liveReplyID = (senderID: string, transactionID: string) =>
	`local:draft:${senderID}:${transactionID}`;

/** 记下刚刚实时到达的消息。 */
export function markMessageArrived(messageID: string) {
	arrivals.add(messageID);
	window.setTimeout(() => arrivals.delete(messageID), JUST_ARRIVED_MS);
}

export function isMessageJustArrived(messageID: string): boolean {
	return arrivals.has(messageID);
}

/** 其他站点机器人正在生成的回复。不进消息缓存，断线后靠有效期清理。 */
export const useChatLiveReplies = create<ChatLiveRepliesState>((set, get) => {
	const update = (conversationID: string, reply: LiveReply) =>
		set((state) => ({
			replies: {
				...state.replies,
				[conversationID]: { ...state.replies[conversationID], [reply.id]: reply },
			},
		}));
	const hideAfter = (conversationID: string, id: string, ttl: number) => {
		window.clearTimeout(timers.get(id));
		timers.set(
			id,
			window.setTimeout(() => {
				timers.delete(id);
				const current = get().replies[conversationID]?.[id];
				if (current?.content) update(conversationID, { ...current, content: "" });
			}, ttl),
		);
	};
	const removeAfter = (conversationID: string, id: string, ttl: number) => {
		window.clearTimeout(timers.get(id));
		timers.set(
			id,
			window.setTimeout(() => {
				timers.delete(id);
				set((state) => {
					const room = state.replies[conversationID];
					if (!room || !(id in room)) return state;
					const { [id]: _removed, ...rest } = room;
					if (Object.keys(rest).length === 0) {
						const { [conversationID]: _empty, ...others } = state.replies;
						return { replies: others };
					}
					return { replies: { ...state.replies, [conversationID]: rest } };
				});
			}, ttl),
		);
	};
	return {
		replies: {},
		receive: (data, occurredAt) => {
			const id = liveReplyID(data.user_id, data.txn_id);
			const current = get().replies[data.conversation_id]?.[id];
			if (current?.messageID) return;
			if (data.cancelled) {
				if (current) {
					update(data.conversation_id, { ...current, rev: data.rev, content: "" });
				}
				return;
			}
			if (!data.content || data.rev <= (current?.rev ?? 0)) return;
			// 刷新页面半途接上草稿时直接展示已有内容，只有首帧才从头打出。
			if (!current && data.rev <= 1) markMessageArrived(id);
			update(data.conversation_id, {
				id,
				senderID: data.user_id,
				rev: data.rev,
				content: data.content,
				startedAt: current?.startedAt ?? occurredAt,
				updatedAt: occurredAt,
			});
			hideAfter(data.conversation_id, id, data.ttl_ms ?? LIVE_REPLY_TTL_MS);
		},
		settle: (conversationID, senderID, transactionID, messageID) => {
			const id = liveReplyID(senderID, transactionID);
			const current = get().replies[conversationID]?.[id];
			if (!current) {
				// 正式消息先于迟到草稿到达时留短时墓碑，防止迟到 message.draft 造出幽灵气泡，到期后彻底清除避免泄漏。
				update(conversationID, {
					id,
					senderID,
					rev: Number.MAX_SAFE_INTEGER,
					content: "",
					startedAt: "",
					updatedAt: "",
					messageID,
				});
				removeAfter(conversationID, id, LIVE_REPLY_TTL_MS);
				return;
			}
			update(conversationID, { ...current, messageID });
			hideAfter(conversationID, id, SETTLE_TTL_MS);
		},
	};
});

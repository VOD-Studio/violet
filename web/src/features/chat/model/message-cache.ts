import type { PagedResponse } from "@shared/api/types";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { chatKeys } from "../api/keys";
import type { ChatConversation, ChatMessage } from "./types";

const SUB_MS_RE = /\.(\d+)/;

/**
 * 与后端仓储排序 `created_at DESC, id DESC` 保持一致的消息先后比较：
 * 先比较毫秒时间戳，再比较纳秒小数位，最后以消息 ID 字典序决胜。
 */
export function compareMessageOrder(
	a: Pick<ChatMessage, "created_at" | "id">,
	b: Pick<ChatMessage, "created_at" | "id">,
): number {
	const msA = Date.parse(a.created_at);
	const msB = Date.parse(b.created_at);
	if (Number.isFinite(msA) && Number.isFinite(msB) && msA !== msB) {
		return msA < msB ? -1 : 1;
	}
	const fracA = (SUB_MS_RE.exec(a.created_at)?.[1] ?? "").padEnd(9, "0").slice(0, 9);
	const fracB = (SUB_MS_RE.exec(b.created_at)?.[1] ?? "").padEnd(9, "0").slice(0, 9);
	if (fracA !== fracB) {
		return fracA < fracB ? -1 : 1;
	}
	if (a.id === b.id) return 0;
	return a.id < b.id ? -1 : 1;
}

/** 消息是否已在本地列表里。 */
export function hasMessage(queryClient: QueryClient, conversationID: string, messageID: string) {
	return Boolean(
		queryClient
			.getQueryData<InfiniteData<PagedResponse<ChatMessage>>>(
				chatKeys.messages(conversationID),
			)
			?.pages.some((page) => page.data.some((item) => item.id === messageID)),
	);
}

/**
 * 把一条新消息按时间倒序合入第一页缓存；若本地尚无首页缓存（如首屏请求在途）
 * 或消息早于当前首页全部消息，返回 false 由调用方失效消息查询，避免丢失或乱序。
 */
export function placeMessage(
	queryClient: QueryClient,
	conversationID: string,
	incoming: ChatMessage,
): boolean {
	let needsInvalidate = false;
	queryClient.setQueryData<InfiniteData<PagedResponse<ChatMessage>>>(
		chatKeys.messages(conversationID),
		(current) => {
			if (!current || current.pages.length === 0) {
				needsInvalidate = true;
				return current;
			}
			let replaced = false;
			const pages = current.pages.map((page) => {
				let pageChanged = false;
				const data = page.data.map((item) => {
					if (
						item.id === incoming.id ||
						(incoming.client_message_id &&
							item.client_message_id === incoming.client_message_id)
					) {
						replaced = true;
						pageChanged = true;
						return {
							...item,
							...incoming,
							// 保留本地已合入的自定义表情，避免事件快照缺省覆盖。
							custom_emote: incoming.custom_emote ?? item.custom_emote,
						};
					}
					return item;
				});
				return pageChanged ? { ...page, data } : page;
			});
			if (replaced) return { ...current, pages };
			const [first, ...rest] = current.pages;
			if (first.data.length > 0) {
				const oldestFirstPage = first.data[first.data.length - 1];
				if (compareMessageOrder(incoming, oldestFirstPage) < 0) {
					needsInvalidate = true;
					return current;
				}
				const insertAt = first.data.findIndex(
					(item) => compareMessageOrder(incoming, item) >= 0,
				);
				const nextData = [...first.data];
				if (insertAt === -1) {
					nextData.push(incoming);
				} else {
					nextData.splice(insertAt, 0, incoming);
				}
				return {
					...current,
					pages: [{ ...first, data: nextData }, ...rest],
				};
			}
			return {
				...current,
				pages: [{ ...first, data: [incoming, ...first.data] }, ...rest],
			};
		},
	);
	return !needsInvalidate;
}

/** 把一条消息在消息列表和会话摘要里都换成已删除，引用它的消息也跟着变。 */
export function markMessageDeleted(
	queryClient: QueryClient,
	conversationID: string,
	messageID: string,
	recalled: boolean,
) {
	const emptied = (message: ChatMessage): ChatMessage => ({
		id: message.id,
		conversation_id: message.conversation_id,
		sender: message.sender,
		type: message.type,
		content: "",
		reactions: [],
		is_deleted: true,
		is_recalled: recalled,
		created_at: message.created_at,
	});
	queryClient.setQueryData<InfiniteData<PagedResponse<ChatMessage>>>(
		chatKeys.messages(conversationID),
		(current) => {
			if (!current) return current;
			let changed = false;
			const pages = current.pages.map((page) => {
				const data = page.data.map((message) => {
					if (message.id === messageID) return emptied(message);
					if (message.reply_to?.id !== messageID) return message;
					const { id, sender, type } = message.reply_to;
					return {
						...message,
						reply_to: { id, sender, type, is_deleted: true, is_recalled: recalled },
					};
				});
				if (data.every((message, index) => message === page.data[index])) return page;
				changed = true;
				return { ...page, data };
			});
			return changed ? { ...current, pages } : current;
		},
	);
	const patchLast = (conversation: ChatConversation): ChatConversation =>
		conversation.last_message?.id === messageID
			? { ...conversation, last_message: emptied(conversation.last_message) }
			: conversation;
	queryClient.setQueryData<ChatConversation>(chatKeys.conversation(conversationID), (current) =>
		current ? patchLast(current) : current,
	);
	queryClient.setQueryData<PagedResponse<ChatConversation>>(
		chatKeys.conversations(),
		(current) => {
			if (!current) return current;
			const data = current.data.map(patchLast);
			return data.some((item, index) => item !== current.data[index])
				? { ...current, data }
				: current;
		},
	);
}

/** 改本地列表里的一条消息，没加载时什么也不做。 */
export function updateMessage(
	queryClient: QueryClient,
	conversationID: string,
	messageID: string,
	change: (message: ChatMessage) => ChatMessage,
) {
	queryClient.setQueryData<InfiniteData<PagedResponse<ChatMessage>>>(
		chatKeys.messages(conversationID),
		(current) =>
			current && {
				...current,
				pages: current.pages.map((page) =>
					page.data.some(({ id }) => id === messageID)
						? {
								...page,
								data: page.data.map((item) =>
									item.id === messageID ? change(item) : item,
								),
							}
						: page,
				),
			},
	);
}

import type { PagedResponse } from "@shared/api/types";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { chatKeys } from "../api/keys";
import type { ChatMessage } from "./types";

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
							// 保留本地已合入的自定义表情或回执字段，避免事件快照缺省覆盖。
							custom_emote: incoming.custom_emote ?? item.custom_emote,
							read_state: incoming.read_state ?? item.read_state,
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

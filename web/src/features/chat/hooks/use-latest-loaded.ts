import { useEffect, useRef, useState } from "react";
import type { ChatConversation, ChatMessage } from "../model/types";

interface LatestLoadedOptions {
	conversation: ChatConversation;
	messages: readonly ChatMessage[];
	/** 至少有一页消息；还没有时由查询自己去取。 */
	loaded: boolean;
	fetching: boolean;
	refetch: () => Promise<{ isSuccess: boolean }>;
}

/**
 * 有未读时，已加载的消息是否到了会话的末条。
 *
 * 缓存在保鲜期内不会自己重取，会话摘要却可能已经往前走；这时补取一次。取成功了仍没有末条
 * （比如刚被删掉）就以取到的为准，取失败则一直算没到，免得拿旧的末条去数未读。
 */
export function useLatestLoaded({
	conversation,
	messages,
	loaded,
	fetching,
	refetch,
}: LatestLoadedOptions) {
	const last = conversation.last_message;
	const [checked, setChecked] = useState<string>();
	const behind =
		conversation.unread_count > 0 &&
		last !== undefined &&
		last.id !== checked &&
		!messages.some(
			({ id, created_at }) =>
				id === last.id || Date.parse(created_at) > Date.parse(last.created_at),
		);
	const lastID = last?.id;
	const missing = behind && loaded && !fetching;
	const asked = useRef<string>(undefined);
	useEffect(() => {
		// 同一条末条只补取一次，失败了也不循环重试
		if (!missing || !lastID || asked.current === lastID) return;
		asked.current = lastID;
		void refetch().then(({ isSuccess }) => {
			if (isSuccess) setChecked(lastID);
		});
	}, [lastID, missing, refetch]);
	return !behind;
}

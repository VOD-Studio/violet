import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { useMessagePins, useSetMessagesPinned } from "../api/message-tools";
import { isGroupKind } from "../lib/conversation";
import type { ChatConversation, ChatMessage, MessagePin } from "../model/types";

const NONE: readonly MessagePin[] = [];
/** 失败由 useSetMessagesPinned 提示。 */
const ignore = () => {};

export interface ConversationPinsInput {
	conversation: ChatConversation;
	/** 能置顶也能取消。 */
	canPin: boolean;
	/** 图钉飞到标题栏，落下时调用 `onLand`。 */
	fly: (message: ChatMessage, onLand: () => void) => void;
}

/** 会话的置顶消息，以及置顶、取消和撤销。 */
export function useConversationPins({ conversation, canPin, fly }: ConversationPinsInput) {
	const { id, kind } = conversation;
	const pins = useMessagePins(id).data ?? NONE;
	const { mutateAsync } = useSetMessagesPinned();
	const pinnedIDs = useMemo(() => new Set(pins.map(({ message }) => message.id)), [pins]);

	const unpin = useCallback(
		(messages: ChatMessage[]) => {
			mutateAsync({ conversationID: id, messages, pinned: false }).then(() => {
				const text =
					messages.length > 1 ? `取消了 ${messages.length} 条置顶` : "取消置顶了";
				toast.success(text, {
					action: {
						label: "撤销",
						onClick: () => {
							mutateAsync({ conversationID: id, messages, pinned: true }).catch(
								ignore,
							);
						},
					},
				});
			}, ignore);
		},
		[id, mutateAsync],
	);
	const toggle = useCallback(
		(message: ChatMessage) => {
			if (pinnedIDs.has(message.id)) return unpin([message]);
			fly(message, () => {
				mutateAsync({ conversationID: id, messages: [message], pinned: true }).then(
					() => toast.success(isGroupKind(kind) ? "已置顶，大家都能看到" : "已置顶"),
					ignore,
				);
			});
		},
		[id, kind, pinnedIDs, fly, unpin, mutateAsync],
	);
	return {
		pins,
		pinnedIDs,
		toggle: canPin ? toggle : undefined,
		unpin: canPin ? unpin : undefined,
	};
}

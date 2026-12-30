import { createContext, useContext } from "react";
import type { ChatMessage } from "../model/types";

/** 消息菜单里要整个会话配合的动作，省略的不显示。 */
export interface MessageActions {
	/** `beside` 为真时在图片旁边打开，图片留在原处。 */
	forward: (message: ChatMessage, beside?: boolean) => void;
	collect?: (message: ChatMessage) => void;
	/** 置顶或取消置顶，没有权限时省略。 */
	togglePin?: (message: ChatMessage) => void;
	pinnedIDs: ReadonlySet<string>;
}

const MessageActionsContext = createContext<MessageActions | null>(null);

export const MessageActionsProvider = MessageActionsContext.Provider;

/** 不在自己的会话里（例如频道预览）时为 null。 */
export function useMessageActions() {
	return useContext(MessageActionsContext);
}

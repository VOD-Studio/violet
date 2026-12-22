import { create } from "zustand";

/** 聊天事件流里到达的一条别人发来的新消息；是否弹轻提示由接线层结合当前页面决定。 */
export interface IncomingChatMessage {
	conversationID: string;
	messageID: string;
	senderID: string;
	/** 该条消息是否提及了当前用户（含 @所有人）。 */
	mentioned?: boolean;
}

interface ChatAlertState {
	/** 最近一条；更新的消息直接顶替，轻提示一次只显示一条。 */
	incoming: IncomingChatMessage | null;
	/** 全局未读中是否包含提及自己的消息，用于浏览器标签页标题闪烁提示。 */
	hasUnreadMention: boolean;
	raise: (message: IncomingChatMessage) => void;
	setHasUnreadMention: (value: boolean) => void;
	clear: () => void;
}

export const useChatAlertStore = create<ChatAlertState>((set) => ({
	incoming: null,
	hasUnreadMention: false,
	raise: (message) =>
		set((state) => ({
			incoming: message,
			hasUnreadMention: state.hasUnreadMention || Boolean(message.mentioned),
		})),
	setHasUnreadMention: (value) =>
		set((state) => (state.hasUnreadMention === value ? state : { hasUnreadMention: value })),
	clear: () => set({ incoming: null }),
}));

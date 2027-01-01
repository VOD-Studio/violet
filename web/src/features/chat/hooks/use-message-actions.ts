import { createContext, useContext } from "react";
import type { ChatMember, ChatMessage } from "../model/types";

/** 消息菜单里要整个会话配合的动作，省略的不显示。 */
export interface MessageActions {
	/** `beside` 为真时在图片旁边打开，图片留在原处。 */
	forward: (message: ChatMessage, beside?: boolean) => void;
	collect?: (message: ChatMessage) => void;
	/** 置顶或取消置顶，没有权限时省略。 */
	togglePin?: (message: ChatMessage) => void;
	pinnedIDs: ReadonlySet<string>;
	/** 交给房主和房管看，只有群和频道里有。 */
	report?: (message: ChatMessage, reason: string) => void;
	/** 以自己的身份引用这条消息回一句，不能发言时省略。 */
	answer?: (message: ChatMessage, text: string) => void;
	/** 能让别人叫来的灵伴停下。 */
	canStopAny: boolean;
	/** 放大看灵伴做了什么。 */
	openWork: (message: ChatMessage, at?: BotWorkPlace) => void;
	/** 占满对话，接着读一条很长的回复。 */
	openReader: (message: ChatMessage) => void;
	/** 本地已加载的一条消息。 */
	findMessage: (id: string) => ChatMessage | undefined;
	memberOf: (userID: string) => ChatMember | undefined;
	/** 菜单开着时让这条消息留在原处，返回的函数解除。 */
	hold: (article: HTMLElement) => () => void;
	/** `hold` 期间用：展开的 `panel` 露不全时整列往上让，但 `line` 不会让出屏幕。 */
	makeRoom: (line: HTMLElement, panel: HTMLElement) => void;
}

/** 放大看时先显示哪一部分。 */
export interface BotWorkPlace {
	tab?: "steps" | "files" | "sources";
	/** 滚动到这一步。 */
	step?: string;
}

const MessageActionsContext = createContext<MessageActions | null>(null);

export const MessageActionsProvider = MessageActionsContext.Provider;

/** 自己引用某条消息说过的话，键是被引用的消息。 */
const MessageAnswersContext = createContext<ReadonlyMap<string, string>>(new Map());

export const MessageAnswersProvider = MessageAnswersContext.Provider;

/** 自己最近一次引用这条消息说了什么。 */
export const useMessageAnswer = (messageID: string) =>
	useContext(MessageAnswersContext).get(messageID);

/** 不在自己的会话里（例如频道预览）时为 null。 */
export function useMessageActions() {
	return useContext(MessageActionsContext);
}

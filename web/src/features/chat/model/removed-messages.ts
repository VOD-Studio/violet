import { useSessionStore } from "@shared/api/session";
import { create } from "zustand";

/** 自己这次撤回或删掉的消息和当时的文字；没有文字时为空串。刷新页面后就没有了。 */
export const useRemovedMessages = create<{ texts: Record<string, string> }>(() => ({ texts: {} }));

export function rememberRemoved(messageID: string, text: string) {
	useRemovedMessages.setState(({ texts }) => ({ texts: { ...texts, [messageID]: text } }));
}

export function forgetRemoved(messageID: string) {
	useRemovedMessages.setState(({ texts: { [messageID]: _, ...texts } }) => ({ texts }));
}

useSessionStore.subscribe((state, previous) => {
	if (state.sessionVersion !== previous.sessionVersion) {
		useRemovedMessages.setState({ texts: {} });
	}
});

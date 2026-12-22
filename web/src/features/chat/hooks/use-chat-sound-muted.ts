import { useSyncExternalStore } from "react";
import { isChatSoundMuted, subscribeChatSoundMuted } from "../lib/chat-sound";

/** 订阅聊天新消息提示音静音状态，供设置栏与跨标签页同步使用。 */
export function useChatSoundMuted(): boolean {
	return useSyncExternalStore(subscribeChatSoundMuted, isChatSoundMuted, () => false);
}

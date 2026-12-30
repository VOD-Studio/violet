import { cn } from "cn";
import {
	type ChatBackground,
	DEFAULT_CHAT_BACKGROUND,
	useChatBackgroundStore,
} from "../../model/appearance-background";

/** 预览只使用传入草稿,不读取或写入已保存偏好。样式在 `lake/lake-theme.css`。 */
export function chatBackgroundClassName(background: ChatBackground): string {
	return cn("chat-lake-scene", `chat-lake-scene-${background}`);
}

/** 当前账号已保存的背景。 */
export function useChatBackground(userID: string): ChatBackground {
	return useChatBackgroundStore((state) => state.backgrounds[userID] ?? DEFAULT_CHAT_BACKGROUND);
}

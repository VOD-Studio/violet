import { cn } from "cn";
import {
	type ChatBackground,
	DEFAULT_CHAT_BACKGROUND,
	useChatBackgroundStore,
} from "../../model/appearance-background";
import { useAppearancePreview } from "../../model/appearance-preview";

/** 背景的类名，样式在 `lake/lake-theme.css`。 */
export function chatBackgroundClassName(background: ChatBackground): string {
	return cn("chat-lake-scene", `chat-lake-scene-${background}`);
}

/** 当前账号已保存的背景。 */
export function useSavedChatBackground(userID: string): ChatBackground {
	return useChatBackgroundStore((state) => state.backgrounds[userID] ?? DEFAULT_CHAT_BACKGROUND);
}

/** 眼前该画的背景：正在换外观时是还没保存的那一种。 */
export function useChatBackground(userID: string): ChatBackground {
	const saved = useSavedChatBackground(userID);
	const preview = useAppearancePreview(({ preview }) =>
		preview?.userID === userID.toLowerCase() ? preview.background : null,
	);
	return preview ?? saved;
}

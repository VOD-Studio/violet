import { useContext } from "react";
import { EMPTY_APPEARANCE } from "../model/appearance-catalog";
import { ChatAppearanceContext } from "../model/appearance-context";
import { useAppearancePreview } from "../model/appearance-preview";

/** 一律按消息/头像的属主解析外观,与当前浏览账号无关；自己正在换外观时先显示还没保存的。 */
export function useChatAppearance(userID: string) {
	const id = userID.toLowerCase();
	const scope = useContext(ChatAppearanceContext);
	const preview = useAppearancePreview(({ preview }) =>
		preview?.userID === id ? preview.appearance : null,
	);
	return preview ?? scope?.values[id] ?? EMPTY_APPEARANCE;
}

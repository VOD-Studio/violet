import { create } from "zustand";
import type { ChatAppearance } from "./appearance";
import type { ChatBackground } from "./appearance-background";

/** 外观侧栏里还没保存的样子，只在自己屏幕上生效。 */
export interface AppearancePreview {
	/** 小写的用户 ID，只换这个人的样子。 */
	userID: string;
	appearance: ChatAppearance;
	background: ChatBackground;
}

interface AppearancePreviewState {
	preview: AppearancePreview | null;
	show: (preview: AppearancePreview | null) => void;
}

export const useAppearancePreview = create<AppearancePreviewState>()((set) => ({
	preview: null,
	show: (preview) => set({ preview }),
}));

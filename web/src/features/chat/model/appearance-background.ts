import { create } from "zustand";
import { persist } from "zustand/middleware";

/** 背景只影响当前浏览器,以登录账号隔离。 */
export const CHAT_BACKGROUNDS = [
	{ id: "lake", name: "湖面" },
	{ id: "ink", name: "落墨" },
	{ id: "light", name: "水底的光" },
	{ id: "drops", name: "水珠" },
	{ id: "plain", name: "素面" },
] as const;

export type ChatBackground = (typeof CHAT_BACKGROUNDS)[number]["id"];

export const DEFAULT_CHAT_BACKGROUND: ChatBackground = "lake";

/** 旧版保存过的背景换成最接近的一种。 */
const LEGACY_BACKGROUNDS: Record<string, ChatBackground> = {
	paper: "ink",
	solid: "plain",
	season: "ink",
};

interface ChatBackgroundState {
	backgrounds: Record<string, ChatBackground>;
	setBackground: (userID: string, background: ChatBackground) => void;
}

function readBackground(value: unknown): ChatBackground | undefined {
	if (typeof value !== "string") return undefined;
	return CHAT_BACKGROUNDS.find(({ id }) => id === value)?.id ?? LEGACY_BACKGROUNDS[value];
}

/** 外观编辑器保存完成后才写入，未保存的草稿不进来；列表底部的选择器选中即写入。 */
export const useChatBackgroundStore = create<ChatBackgroundState>()(
	persist(
		(set) => ({
			backgrounds: {},
			setBackground: (userID, background) => {
				if (!userID) {
					return;
				}
				set((state) => ({ backgrounds: { ...state.backgrounds, [userID]: background } }));
			},
		}),
		{
			name: "violet:chat-backgrounds",
			partialize: (state) => ({ backgrounds: state.backgrounds }),
			merge: (persisted, current) => {
				const backgrounds: Record<string, ChatBackground> = {};
				if (persisted && typeof persisted === "object" && "backgrounds" in persisted) {
					const values = persisted.backgrounds;
					if (values && typeof values === "object") {
						for (const [userID, background] of Object.entries(values)) {
							const known = readBackground(background);
							if (userID && known) backgrounds[userID] = known;
						}
					}
				}
				return { ...current, backgrounds };
			},
		},
	),
);

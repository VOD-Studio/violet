import { create } from "zustand";

export type ChatStreamStatus = "idle" | "connecting" | "open" | "reconnecting" | "syncing";

interface ChatStreamState {
	status: ChatStreamStatus;
	setStatus: (status: ChatStreamStatus) => void;
}

/** 聊天 SSE 连接与前台恢复同步状态，驱动会话顶栏「连接中… / 更新中…」反馈。 */
export const useChatStreamStore = create<ChatStreamState>((set) => ({
	status: "idle",
	setStatus: (status) => set((prev) => (prev.status === status ? prev : { status })),
}));

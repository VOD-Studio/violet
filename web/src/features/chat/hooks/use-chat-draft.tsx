import type { ImageUploadReference } from "@shared/lib/image-upload-task";
import { stripImagePlaceholders } from "@shared/ui/rich-text-input/use-rich-text-input";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useState,
	useSyncExternalStore,
} from "react";
import type { ChatMessage } from "../model/types";

/** 输入框上方等待发送的视频或文件。 */
export interface DraftFile extends ImageUploadReference {
	kind: "video" | "file";
}

type ChatDraft = {
	content: string;
	images: ImageUploadReference[];
	files: DraftFile[];
	reply: ChatMessage | null;
};

type Uploads = "images" | "files";
type DraftCache = Map<
	string,
	Partial<ChatDraft> & { releases?: Partial<Record<Uploads, (() => void)[]>> }
>;
interface DraftStore {
	drafts: DraftCache;
	/** 草稿变化时通知会话列表。 */
	listeners: Set<() => void>;
}
const DraftContext = createContext<DraftStore | null>(null);
const EMPTY_DRAFT: ChatDraft = { content: "", images: [], files: [], reply: null };

/** 草稿只在本次工作区内按会话隔离；离开工作区后释放本地预览，不写浏览器存储。 */
export function ChatDraftProvider({ children }: { children: ReactNode }) {
	const [store] = useState<DraftStore>(() => ({ drafts: new Map(), listeners: new Set() }));
	useEffect(
		() => () => {
			for (const draft of store.drafts.values()) {
				for (const releases of Object.values(draft.releases ?? {})) {
					for (const release of releases) release();
				}
			}
			store.drafts.clear();
		},
		[store],
	);
	return <DraftContext value={store}>{children}</DraftContext>;
}

/** 保留输入字段的即时值，组件卸载后仍可从当前工作区恢复。 */
export function useChatDraftField<K extends keyof ChatDraft>(conversationID: string, field: K) {
	const store = useContext(DraftContext);
	const cache = store?.drafts;
	const [state, setState] = useState(() => ({
		conversationID,
		value: cache?.get(conversationID)?.[field] ?? EMPTY_DRAFT[field],
	}));
	let value = state.value;
	if (state.conversationID !== conversationID) {
		value = cache?.get(conversationID)?.[field] ?? EMPTY_DRAFT[field];
		setState({ conversationID, value });
	}
	const update = useCallback(
		(next: ChatDraft[K]) => {
			if (store && cache) {
				const draft = cache.get(conversationID) ?? {};
				if (field === "images" || field === "files") {
					const uploads = next as ImageUploadReference[];
					const releases = uploads.map(({ task }) => task.retain());
					for (const release of draft.releases?.[field as Uploads] ?? []) release();
					draft.releases = { ...draft.releases, [field]: releases };
				}
				cache.set(conversationID, { ...draft, [field]: next });
				for (const listener of store.listeners) listener();
			}
			setState({ conversationID, value: next });
		},
		[store, cache, conversationID, field],
	);
	return [value, update] as const;
}

const subscribeNothing = () => () => {};

/**
 * 一个会话还没发出的内容，给会话列表用；没有时为空串。
 *
 * @returns 文字草稿的原文（含占位符）；只有图片、视频或文件时是「N 个待发的文件」
 */
export function useChatDraftSummary(conversationID: string): string {
	const store = useContext(DraftContext);
	const subscribe = useCallback(
		(listener: () => void) => {
			if (!store) return () => {};
			store.listeners.add(listener);
			return () => store.listeners.delete(listener);
		},
		[store],
	);
	return useSyncExternalStore(store ? subscribe : subscribeNothing, () =>
		summarizeDraft(store?.drafts.get(conversationID)),
	);
}

function summarizeDraft(draft: Partial<ChatDraft> | undefined): string {
	if (!draft) return "";
	if (stripImagePlaceholders(draft.content ?? "").trim()) return draft.content ?? "";
	const waiting = (draft.images?.length ?? 0) + (draft.files?.length ?? 0);
	return waiting > 0 ? `${waiting} 个待发的文件` : "";
}

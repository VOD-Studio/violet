import type { ImageUploadReference } from "@shared/lib/image-upload-task";
import { formatTime } from "@shared/ui/audio-preview/utils/format";
import { stripImagePlaceholders } from "@shared/ui/rich-text-input/use-rich-text-input";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from "react";
import { DEFAULT_VIDEO_QUALITY, type VideoQuality } from "../lib/video-quality";
import type { ChatMessage } from "../model/types";

/** 输入框上方等待发送的视频或文件。 */
export interface DraftFile extends ImageUploadReference {
	kind: "video" | "file";
}

/** 切走时停下的录音，回到会话可以试听、接着录或发送。 */
export interface ParkedVoice {
	segments: Blob[];
	/** 已录的毫秒数。 */
	recorded: number;
	file: Promise<File>;
	levels: number[];
}

type ChatDraft = {
	content: string;
	images: ImageUploadReference[];
	files: DraftFile[];
	/** 草稿里的视频共用一个清晰度。 */
	videoQuality: VideoQuality;
	reply: ChatMessage | null;
};

type Uploads = "images" | "files";
type DraftCache = Map<
	string,
	Partial<ChatDraft> & {
		voice?: ParkedVoice;
		releases?: Partial<Record<Uploads, (() => void)[]>>;
	}
>;
interface DraftStore {
	drafts: DraftCache;
	/** 草稿变化时通知会话列表。 */
	listeners: Set<() => void>;
}
const DraftContext = createContext<DraftStore | null>(null);
const EMPTY_DRAFT: ChatDraft = {
	content: "",
	images: [],
	files: [],
	videoQuality: DEFAULT_VIDEO_QUALITY,
	reply: null,
};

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

/**
 * 把一段文字接到会话草稿后面。
 *
 * @remarks 只改草稿，已经打开的输入框要重新挂载才会显示。
 */
export function useAppendDraft(conversationID: string) {
	const store = useContext(DraftContext);
	return useCallback(
		(text: string) => {
			if (!store) return;
			const draft = store.drafts.get(conversationID);
			const content = draft?.content?.trim() ? `${draft.content}\n${text}` : text;
			store.drafts.set(conversationID, { ...draft, content });
			for (const listener of store.listeners) listener();
		},
		[store, conversationID],
	);
}

/** 存取一个会话停下的录音；取走后草稿里就没有了。工作区外不保存。 */
export function useParkedVoice(conversationID: string) {
	const store = useContext(DraftContext);
	return useMemo(() => {
		const set = (voice: ParkedVoice | undefined) => {
			if (!store) return;
			store.drafts.set(conversationID, { ...store.drafts.get(conversationID), voice });
			for (const listener of store.listeners) listener();
		};
		return {
			take() {
				const voice = store?.drafts.get(conversationID)?.voice;
				if (voice) set(undefined);
				return voice;
			},
			put: (voice: ParkedVoice) => set(voice),
		};
	}, [store, conversationID]);
}

const subscribeNothing = () => () => {};

/**
 * 一个会话还没发出的内容，给会话列表用；没有时为空串。
 *
 * @returns 文字草稿的原文（含占位符）；有停下的录音时是「语音 0:12」，只有图片、视频或文件时是「N 个待发的文件」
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

function summarizeDraft(draft: (Partial<ChatDraft> & { voice?: ParkedVoice }) | undefined): string {
	if (!draft) return "";
	if (draft.voice) return `语音 ${formatTime(Math.floor(draft.voice.recorded / 1000))}`;
	if (stripImagePlaceholders(draft.content ?? "").trim()) return draft.content ?? "";
	const waiting = (draft.images?.length ?? 0) + (draft.files?.length ?? 0);
	return waiting > 0 ? `${waiting} 个待发的文件` : "";
}

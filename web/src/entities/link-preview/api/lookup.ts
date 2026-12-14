import { apiPost, ensureCSRFToken } from "@shared/api/request";
import type { LinkPreviewLookup, LinkPreviewState } from "../model/types";

interface WaitingLookup {
	url: string;
	resolve: (state: LinkPreviewState) => void;
	reject: (error: unknown) => void;
}

const waiting: WaitingLookup[] = [];

/** 各卡片的轮询定时器是独立任务，跨任务短暂合并，避免每个 URL 单独消耗查询额度。 */
export function lookupLinkPreview(url: string): Promise<LinkPreviewState> {
	const { promise, resolve, reject } = Promise.withResolvers<LinkPreviewState>();
	waiting.push({ url, resolve, reject });
	if (waiting.length === 1) setTimeout(flush, 25);
	return promise;
}

async function flush() {
	const batch = waiting.splice(0);
	try {
		await ensureCSRFToken();
		const urls = [...new Set(batch.map((item) => item.url))];
		for (let start = 0; start < urls.length; start += 10) {
			const group = urls.slice(start, start + 10);
			const result = await apiPost<LinkPreviewLookup>("/link-cards/lookup", { urls: group });
			for (const item of batch) {
				if (!group.includes(item.url)) continue;
				const card = result.cards[item.url] ?? null;
				const pending = result.pending.includes(item.url);
				if (!card && !pending && !result.unavailable.includes(item.url)) {
					item.reject(new Error("链接预览响应缺少请求状态"));
				} else {
					item.resolve({ url: item.url, card, pending });
				}
			}
		}
	} catch (error) {
		for (const item of batch) item.reject(error);
	}
}

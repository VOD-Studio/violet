import { apiGet, apiPost } from "@shared/api/request";
import type { DrawSettings } from "../model/types";

export interface DrawPresetCreatedDTO {
	code: string;
	expires_at: string;
}

export interface DrawPresetDTO {
	code: string;
	payload: Partial<DrawSettings>;
	expires_at: string;
}

/**
 * 将当前抽签配置保存为服务端短链预设（默认 30 天有效）。
 */
export const createDrawPreset = (settings: DrawSettings): Promise<DrawPresetCreatedDTO> =>
	apiPost<DrawPresetCreatedDTO>(
		"/draw-presets",
		{ payload: settings },
		{ __skipAuthDialog: true },
	);

/**
 * 按短码公开读取跨设备抽签配置快照。
 */
export const fetchDrawPreset = (code: string, signal?: AbortSignal): Promise<DrawPresetDTO> =>
	apiGet<DrawPresetDTO>(`/draw-presets/${encodeURIComponent(code)}`, {
		__skipAuthDialog: true,
		"axios-retry": { retries: 0 },
		signal,
	});

/** 构造对外分享的纯净短链（如 https://xunrua.top/draw/k8m2x9），不含任何规则查询参数。 */
export function buildShortPresetUrl(origin: string, code: string): string {
	return new URL(`/draw/${encodeURIComponent(code)}`, origin).toString();
}

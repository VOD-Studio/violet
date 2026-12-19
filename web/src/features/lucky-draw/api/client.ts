import { apiGet, apiPost, ensureCSRFToken } from "@shared/api/request";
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
 *
 * @remarks 首次访问公开抽签页可能尚未持有 CSRF Cookie，先引导取一次令牌再提交，避免匿名访客触发 403。
 */
export const createDrawPreset = async (settings: DrawSettings): Promise<DrawPresetCreatedDTO> => {
	await ensureCSRFToken();
	return apiPost<DrawPresetCreatedDTO>(
		"/draw-presets",
		{ payload: settings },
		{ __skipAuthDialog: true },
	);
};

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

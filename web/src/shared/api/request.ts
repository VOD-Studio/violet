import type { AxiosRequestConfig } from "axios";
import { getCSRFToken } from "./csrf";
import { ApiError } from "./error";
import { httpClient, type UnpackedResponse } from "./http";
import type { PagedResponse } from "./types";

/**
 * 请求辅助层
 *
 * httpClient 的 response interceptor 已把后端统一信封拆成
 * { data, pagination } 即 UnpackedResponse。本层在其上再解一层，
 * 让业务层直接拿到业务数据，消除各处重复的 res.data.data 取值。
 *
 * 约定：所有 /api/v1 接口都走统一信封，故此处假定响应已被 unpack。
 */

/**
 * GET 单值接口，返回业务数据
 *
 * @param url 相对 baseURL 的路径，如 /auth/me
 * @param config axios 配置，常用于传 params
 */
export const apiGet = async <T>(url: string, config?: AxiosRequestConfig): Promise<T> => {
	const res = await httpClient.get<UnpackedResponse<T>>(url, config);
	return res.data.data;
};

/**
 * GET 分页列表接口，返回数据列表与分页元数据
 *
 * @param url 相对 baseURL 的路径
 * @param config axios 配置，通常传 { params: { page, limit, ... } }
 */
export const apiGetPaged = async <T>(
	url: string,
	config?: AxiosRequestConfig,
): Promise<PagedResponse<T>> => {
	const res = await httpClient.get<PagedResponse<T>>(url, config);
	return res.data;
};

/**
 * POST 写接口，返回业务数据
 *
 * @param url 相对 baseURL 的路径
 * @param body 请求体，省略时发送空体
 * @param config axios 配置，文件上传等场景需覆盖 headers
 */
export const apiPost = async <T>(
	url: string,
	body?: unknown,
	config?: AxiosRequestConfig,
): Promise<T> => {
	const res = await httpClient.post<UnpackedResponse<T>>(url, body, config);
	return res.data.data;
};

/** 上传时允许的最长停顿：这么久没有发出新的数据，也没有等到响应，就视为断线。 */
export const UPLOAD_STALL_MS = 60_000;

/** 上传请求的附加选项。 */
export interface ApiUploadOptions extends AxiosRequestConfig {
	/** 浏览器已发出的请求体字节数，不代表服务端已经保存。 */
	onProgress?: (sent: number) => void;
}

/**
 * 发送文件内容的写接口，返回业务数据。
 *
 * 文件大小和线路快慢都不固定，因此不限制总时长，只在长时间没有进展时中止。
 */
export const apiUpload = async <T>(
	method: "post" | "put",
	url: string,
	body: FormData | ArrayBuffer,
	{ onProgress, signal, ...config }: ApiUploadOptions = {},
): Promise<T> => {
	const controller = new AbortController();
	const abort = () => controller.abort();
	let stalled = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const extend = () => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			stalled = true;
			abort();
		}, UPLOAD_STALL_MS);
	};
	if (signal?.aborted) abort();
	signal?.addEventListener?.("abort", abort, { once: true });
	extend();
	try {
		const res = await httpClient.request<UnpackedResponse<T>>({
			...config,
			method,
			url,
			data: body,
			timeout: 0,
			signal: controller.signal,
			onUploadProgress: ({ loaded }) => {
				extend();
				onProgress?.(loaded);
			},
		});
		return res.data.data;
	} catch (error) {
		if (stalled) throw ApiError.network("上传超时，请检查网络后重试");
		throw error;
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener?.("abort", abort);
	}
};

/**
 * PUT 写接口，返回业务数据
 */
export const apiPut = async <T>(
	url: string,
	body?: unknown,
	config?: AxiosRequestConfig,
): Promise<T> => {
	const res = await httpClient.put<UnpackedResponse<T>>(url, body, config);
	return res.data.data;
};

/**
 * PATCH 写接口，返回业务数据
 */
export const apiPatch = async <T>(
	url: string,
	body?: unknown,
	config?: AxiosRequestConfig,
): Promise<T> => {
	const res = await httpClient.patch<UnpackedResponse<T>>(url, body, config);
	return res.data.data;
};

/**
 * DELETE 写接口，返回业务数据，删除类接口通常 data 为 null
 */
export const apiDelete = async <T>(url: string, config?: AxiosRequestConfig): Promise<T> => {
	const res = await httpClient.delete<UnpackedResponse<T>>(url, config);
	return res.data.data;
};

let csrfRequest: Promise<void> | undefined;

/**
 * 确保客户端已持有 CSRF Cookie；缺失时发一次 `GET /auth/csrf-token`，并发调用复用同一请求。
 */
export async function ensureCSRFToken(): Promise<void> {
	if (getCSRFToken()) return;
	csrfRequest ??= apiGet("/auth/csrf-token")
		.then(() => undefined)
		.finally(() => {
			csrfRequest = undefined;
		});
	await csrfRequest;
}

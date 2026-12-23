import { ApiError, parseRetryAt } from "@shared/api/error";
import axios, { type AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from "axios";
import axiosRetry from "axios-retry";
import { CSRF_HEADER, getCSRFToken } from "./csrf";
import { useLoginDialogStore } from "./login-dialog-store";
import { isSessionActive } from "./session";
import { onSessionExpired } from "./session-expired";
import type { Envelope, Pagination } from "./types";

declare module "axios" {
	interface AxiosRequestConfig {
		/**
		 * 跳过 401 弹窗处理。
		 *
		 * 用于「身份认证」类请求（login/register/verify-email/logout 等）：
		 * 它们的 401/403 是业务结果，不应触发登录弹窗。
		 * 设为 true 时，401 走普通错误流直接 reject，由调用方处理。
		 */
		__skipAuthDialog?: boolean;
	}
}

/**
 * HttpClientOptions - createHttpClient 的参数
 */
export interface HttpClientOptions {
	/** 覆盖默认 baseURL；SSR 必须传绝对 URL */
	baseURL?: string;
	/**
	 * SSR 转发入口请求的 cookie header
	 * Node server 是长驻进程，必须每请求独立实例并注入对应 cookie，
	 * 避免跨请求 cookie 串扰（A 请求的 cookie 注入到 B 请求）。
	 */
	forwardedCookie?: string;
}

/**
 * UnpackedResponse - httpClient 解包后的成功响应形态
 *
 * 后端 envelope `{ data, meta.pagination }` 在 response interceptor 中
 * 被拆成此结构，业务层直接拿 data 与 pagination，无需感知 envelope。
 *
 * 注意：axios 调用泛型应针对 T（业务数据类型），而不是 Envelope<T>。
 *
 * @typeParam T - 业务数据类型
 */
export interface UnpackedResponse<T = unknown> {
	/** 业务数据 */
	data: T;
	/** 分页元数据（仅列表接口存在） */
	pagination?: Pagination;
}

/**
 * getBaseUrl - 根据 SSR/客户端环境返回 axios baseURL
 *
 * - 客户端：相对 /api/v1，由反向代理转发到后端（同源，cookie 自动携带）
 * - 服务端：优先读运行时环境变量（同一构建产物可按部署/契约环境切换后端地址），
 *   再退到构建期内联的 VITE_SSR_API_BASE_URL，最后用本地默认值
 */
const getBaseUrl = (): string => {
	if (typeof window === "undefined") {
		if (typeof process !== "undefined" && process.env?.VITE_SSR_API_BASE_URL) {
			return process.env.VITE_SSR_API_BASE_URL;
		}
		return import.meta.env.VITE_SSR_API_BASE_URL || "http://localhost:9090/api/v1";
	}
	return import.meta.env.VITE_API_BASE_URL || "/api/v1";
};

/**
 * createHttpClient - 创建配好 interceptors 的 axios 实例
 *
 * 装配职责（按执行顺序）：
 * 1. withCredentials: true（跨域携带 session/csrf cookie）
 * 2. axiosRetry：仅 ERR_NETWORK/ETIMEDOUT/5xx 重试 2 次，业务 4xx 不重试
 * 3. request interceptor：写请求自动注入 X-CSRF-Token header
 * 4. response success interceptor：拆 JSON envelope；Blob/ArrayBuffer 原样返回
 * 5. response error interceptor：已登录会话收到 401 时清 auth 缓存并弹窗重登
 *
 * @param opts SSR 时传 forwardedCookie；客户端默认不传
 * @returns 配好的 axios 实例
 */
export const createHttpClient = (opts: HttpClientOptions = {}): AxiosInstance => {
	const client = axios.create({
		baseURL: opts.baseURL || getBaseUrl(),
		timeout: 15000,
		withCredentials: true,
	});

	if (opts.forwardedCookie) {
		client.defaults.headers.common.Cookie = opts.forwardedCookie;
	}

	axiosRetry(client, {
		retries: 2,
		retryCondition: (err: AxiosError) => {
			// 仅网络错误或服务端错误重试；业务 4xx 重试无意义且可能放大问题
			if (err.code === "ERR_NETWORK" || err.code === "ETIMEDOUT") return true;
			const status = err.response?.status ?? 0;
			return status >= 500;
		},
		retryDelay: axiosRetry.exponentialDelay,
	});

	// 写请求自动注入 CSRF token（配合后端 double-submit 校验）
	client.interceptors.request.use((config: InternalAxiosRequestConfig) => {
		const method = config.method?.toLowerCase();
		if (method && method !== "get") {
			const token = getCSRFToken();
			if (token) {
				config.headers.set(CSRF_HEADER, token);
			}
		}
		return config;
	});

	// 成功响应：附件原样返回；JSON 拆 envelope，业务层不感知 { data, meta } 结构
	client.interceptors.response.use(
		(response) => {
			if (
				response.config.responseType === "blob" ||
				response.config.responseType === "arraybuffer"
			) {
				return response;
			}
			const env = response.data as Envelope;
			const unpacked: UnpackedResponse = {
				data: env.data,
				pagination: env.meta?.pagination,
			};
			response.data = unpacked;
			return response;
		},
		async (err: AxiosError) => {
			if (axios.isCancel(err)) throw err;
			const status = err.response?.status ?? 0;
			const retryHeader = err.response?.headers["retry-after"];
			const retryAfter = typeof retryHeader === "string" ? retryHeader : undefined;
			const dateHeader = err.response?.headers.date;
			const retryAt = parseRetryAt(
				retryAfter,
				Date.now(),
				typeof dateHeader === "string" ? dateHeader : undefined,
			);

			// 游客和 SSR 的 401 只返回错误，不触发客户端会话过期。
			// 保留 sessionActive 供原地重登；登出或取消重登后，迟到的 401 不再弹窗。
			if (status === 401 && err.config && !err.config.__skipAuthDialog && isSessionActive()) {
				onSessionExpired();
				useLoginDialogStore.getState().open();
			}

			let responseData: unknown = err.response?.data;
			if (responseData instanceof Blob && responseData.type.includes("json")) {
				try {
					responseData = JSON.parse(await responseData.text());
				} catch {
					// 非 JSON 二进制错误继续使用 Axios 的兜底消息。
				}
			}
			const body = responseData as
				| (Envelope & {
						error?: string;
						message?: string;
						details?: Record<string, string[]>;
						request_id?: string;
						// 后端错误响应可携带非标准字段（如 409 LINK_CONFIRMATION_REQUIRED
						// 的 link_token/email/has_password），index signature 使整型
						// 可直接赋给 ApiError.data 而无需双重断言。
						[key: string]: unknown;
				  })
				| undefined;

			if (body?.error) {
				throw new ApiError({
					error: body.error,
					message: body.message ?? "请求失败",
					status,
					retryAfter,
					retryAt,
					details: body.details,
					requestId: body.request_id,
					// 透传原始 body：409 LINK_CONFIRMATION_REQUIRED 等场景的非标准字段
					//（link_token/email/has_password）从这里到达调用方。
					data: body,
				});
			}

			if (err.code === "ERR_NETWORK" || err.code === "ETIMEDOUT") {
				throw ApiError.network();
			}

			// axios 用同一个错误码表示超时和请求中断，只有超时带有这段文字
			if (err.code === "ECONNABORTED" && err.message.startsWith("timeout")) {
				throw ApiError.network("请求超时，请稍后重试");
			}

			throw new ApiError({
				error: "UNKNOWN",
				message: err.message || "未知错误",
				status,
				retryAfter,
				retryAt,
			});
		},
	);

	return client;
};

/**
 * httpClient - 客户端单例
 *
 * 客户端全局共享，浏览器自动管理 cookie，无跨请求串扰问题。
 * SSR 不使用此变量——每请求通过 createHttpClient({ forwardedCookie }) 独立创建。
 */
export const httpClient = createHttpClient();

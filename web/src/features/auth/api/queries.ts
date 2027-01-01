import type { UserDTO } from "@entities/user/model/types";
import { getCSRFToken } from "@shared/api/csrf";
import { clientQueryClient } from "@shared/api/query-client";
import { apiGet, apiPost } from "@shared/api/request";
import { markSessionActive, useSessionStore } from "@shared/api/session";
import { registerSessionExpiredHandler } from "@shared/api/session-expired";
import {
	type QueryClient,
	type QueryFilters,
	type UseQueryResult,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useHydrated } from "@tanstack/react-router";
import type { CsrfTokenResponse, InvitePreview } from "../model/types";
import { authKeys } from "./keys";

const viewerQueries: QueryFilters = {
	predicate: (query) => query.meta?.viewerDependent === true,
};

/** 会话 Cookie 更新后，丢弃上一个访问者的公开查询结果，再刷新用户身份。 */
export function refreshAuthCache(qc: QueryClient): void {
	void qc.resetQueries(viewerQueries);
	void qc.invalidateQueries({ queryKey: authKeys.me() });
	markSessionActive();
}

/**
 * useLogout（主动登出）、LoginDialog 取消重登、401 拦截器（被动过期）共用：
 * me 写成 null 让 useMe 订阅者立即翻回未登录态，csrf 与会话私有缓存移除。
 * me 不能用 invalidate/remove——会触发 refetch；置 null 配合 staleTime: Infinity
 * 阻止自动重试。
 */
export const clearAuthCache = (qc: QueryClient): void => {
	const sessionQueries: QueryFilters = {
		predicate: (query) => query.meta?.sessionScoped === true,
	};
	void qc.cancelQueries(sessionQueries);
	qc.removeQueries(sessionQueries);
	void qc.cancelQueries({ queryKey: authKeys.me() });
	qc.setQueryData<UserDTO | null>(authKeys.me(), null);
	qc.removeQueries({ queryKey: authKeys.csrfToken() });
	void qc.resetQueries(viewerQueries);
};

// 注册会话失效清理：401 拦截器调 onSessionExpired → clearAuthCache(clientQueryClient)。
// queries.ts 被 useMe 消费（Header/Profile 必加载），顶层注册保证 401 发生前 handler 已就位。
registerSessionExpiredHandler(() => {
	clearAuthCache(clientQueryClient);
});

/**
 * fetchCsrfToken - 调后端 GET /auth/csrf-token 获取 CSRF token
 *
 * double-submit 模式下，未登录用户发起 login/register 前需先取 CSRF cookie。
 * 已登录用户调用会刷新 token 防止长期不变。响应体同时返回 token 字符串，
 * 但攻击者拿不到 cookie 故无法伪造 header，可安全暴露。
 *
 * @returns 包含 csrf_token 字符串的对象
 */
export const fetchCsrfToken = (): Promise<CsrfTokenResponse> =>
	apiGet<CsrfTokenResponse>("/auth/csrf-token");

/**
 * useCsrfToken - 获取 CSRF token 的 hook 形态
 *
 * double-submit 模式下，未登录用户发起 login/register 前需先取 CSRF cookie。
 * 用 useQuery 包裹：同一 queryKey 的 in-flight 请求自动去重，规避 React
 * StrictMode dev 双调用 effect 带来的重复请求与 token/cookie 竞态。
 *
 * staleTime 与后端 violet_csrf cookie MaxAge 对齐，避免页面反复进出或弹窗
 * 反复开关时重复请求；登出时由 useLogout 清缓存以防陈旧 token 命中。
 *
 * @param options enabled 可按需关闭，LoginDialog 仅在弹窗打开时请求
 * @returns CSRF token 字符串，未取到返回空串
 */
export const useCsrfToken = (options: { enabled?: boolean } = {}): string => {
	const { data } = useQuery({
		queryKey: authKeys.csrfToken(),
		queryFn: fetchCsrfToken,
		enabled: options.enabled,
		// violet_csrf cookie MaxAge 为 1 小时，token 在此期间有效
		staleTime: 60 * 60 * 1000,
	});
	return data?.csrf_token ?? "";
};

/**
 * fetchMe - 调后端 GET /auth/me 获取当前登录用户信息
 *
 * 需携带 session cookie，httpClient 自动 withCredentials。
 *
 * __skipAuthDialog=true：这是「身份探活」请求，401 时不应触发登录弹窗，
 * 否则登出后导航重跑 getAuthSession/useMe 会撞 401 → 弹窗干扰用户。
 * 401 直接 reject，由调用方（getAuthSession 的 try/catch、useMe 的 error 态）处理。
 *
 * @returns 当前登录用户完整信息
 */
export const fetchMe = (): Promise<UserDTO> =>
	apiGet<UserDTO>("/auth/me", { __skipAuthDialog: true });

/**
 * useMe - 当前登录用户 hook
 *
 * 没有会话时不请求：游客的身份已由 SSR 探明，再问只会得到 401。
 * 缓存 key 为 auth.me，写操作成功后通过 invalidate 触发刷新。
 *
 * 接管服务端页面期间一律当作还不知道是谁：服务端不查用户，而页头可能已经先取到，
 * 晚一步接管的部分直接用它就会和服务端的内容对不上。
 *
 * staleTime 设为 Infinity：用户资料只在显式 invalidate 时刷新，避免登出后
 * 窗口聚焦或组件重挂时再次请求 /auth/me 导致 401。
 *
 * @param options 透传 useQuery 选项，常用于禁用自动请求
 */
export const useMe = (options: { enabled?: boolean } = {}): UseQueryResult<UserDTO | null> => {
	const sessionActive = useSessionStore((state) => state.sessionActive);
	const hydrated = useHydrated();
	return useQuery<UserDTO | null>({
		queryKey: hydrated ? authKeys.me() : [...authKeys.me(), "hydrating"],
		queryFn: fetchMe,
		enabled: hydrated && sessionActive && (options.enabled ?? true),
		staleTime: Infinity,
	});
};

/**
 * useInvitePreview - 注册页校验邀请链接（POST，令牌不进访问日志）
 *
 * 只读校验，不占用次数；过期、撤销、用完时 reason 给出原因。
 */
export const useInvitePreview = (token: string | undefined) => {
	const qc = useQueryClient();
	return useQuery({
		queryKey: authKeys.invitePreview(token ?? ""),
		queryFn: async () => {
			// 直接打开邀请链接时可能还没有 CSRF cookie，POST 会被中间件拒掉；先取到 token 再校验。
			if (!getCSRFToken()) {
				await qc.fetchQuery({
					queryKey: authKeys.csrfToken(),
					queryFn: fetchCsrfToken,
					staleTime: 0,
				});
			}
			return apiPost<InvitePreview>(
				"/auth/invites/preview",
				{ token },
				{ __skipAuthDialog: true },
			);
		},
		enabled: !!token,
		staleTime: 60 * 1000,
		retry: false,
	});
};

import { userKeys } from "@entities/user/api/keys";
import type { UserDTO } from "@entities/user/model/types";
import { CSRF_HEADER, getCSRFToken } from "@shared/api/csrf";
import { apiDelete, apiPatch, apiPost } from "@shared/api/request";
import { clearSessionActive } from "@shared/api/session";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { forgetInvite, pendingInvite } from "../lib/pending-invite";
import type {
	BindingsDTO,
	ChangePasswordRequest,
	ForgotPasswordRequest,
	LoginRequest,
	LoginResponse,
	MessageResponse,
	RegisterRequest,
	RegisterResponse,
	ResetPasswordRequest,
	UpdatedProfile,
	UpdateProfileRequest,
	VerifyEmailRequest,
} from "../model/types";
import { authKeys } from "./keys";
import { clearAuthCache, refreshAuthCache } from "./queries";

/**
 * useRegister - 注册并触发邮箱验证邮件
 *
 * @returns 待验证注册的响应；首次创建时返回邮箱更正凭据。
 */
export const useRegister = () =>
	useMutation({
		mutationFn: (body: RegisterRequest) =>
			// 主动认证请求，401/403 是业务结果，不触发登录弹窗
			apiPost<RegisterResponse>("/auth/register", body, { __skipAuthDialog: true }),
	});

/**
 * useVerifyEmail - 用验证码激活账户
 *
 * @returns POST /auth/verify-email，成功 data 为 null
 */
export const useVerifyEmail = () =>
	useMutation({
		mutationFn: (body: VerifyEmailRequest) =>
			apiPost<MessageResponse>("/auth/verify-email", body, { __skipAuthDialog: true }),
	});

/**
 * useLogin - 账号密码登录
 *
 * 成功后后端通过 HttpOnly cookie 下发 session，响应体仅返回 user_id。
 * onSuccess 主动拉取最新用户信息。
 *
 * @param csrfToken 可选的 CSRF token；当浏览器 cookie 未成功写入时，可显式传入并写入请求头。
 * @returns POST /auth/login，返回登录响应
 */
export const useLogin = (csrfToken?: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: LoginRequest) => {
			const token = csrfToken || getCSRFToken();
			return apiPost<LoginResponse>("/auth/login", body, {
				headers: token ? { [CSRF_HEADER]: token } : undefined,
				// login 本身就是认证请求，401 是正常业务结果（密码错/账户禁用），
				// 不应触发登录弹窗。
				__skipAuthDialog: true,
			});
		},
		onSuccess: () => refreshAuthCache(qc),
	});
};

/** 首次第三方登录即注册：带上注册页暂存的邀请令牌，老用户登录时后端忽略它。 */
const withPendingInvite = (body: { credential: string }) => {
	const invite_token = pendingInvite();
	return invite_token ? { ...body, invite_token } : body;
};

/**
 * googleLogin - POST /auth/google
 */
export const googleLogin = (credential: string, csrfToken?: string) => {
	const token = csrfToken || getCSRFToken();
	return apiPost<LoginResponse>("/auth/google", withPendingInvite({ credential }), {
		headers: token ? { [CSRF_HEADER]: token } : undefined,
		__skipAuthDialog: true,
	});
};

/**
 * useGoogleLoginMutation - Google 登录
 */
export const useGoogleLoginMutation = (csrfToken?: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (credential: string) => googleLogin(credential, csrfToken),
		onSuccess: () => {
			forgetInvite();
			return refreshAuthCache(qc);
		},
	});
};

/**
 * githubLogin - POST /auth/github
 */
export const githubLogin = (credential: string, csrfToken?: string) => {
	const token = csrfToken || getCSRFToken();
	return apiPost<LoginResponse>("/auth/github", withPendingInvite({ credential }), {
		headers: token ? { [CSRF_HEADER]: token } : undefined,
		__skipAuthDialog: true,
	});
};

/**
 * useGithubLoginMutation - GitHub 登录
 */
export const useGithubLoginMutation = (csrfToken?: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (credential: string) => githubLogin(credential, csrfToken),
		onSuccess: () => {
			forgetInvite();
			return refreshAuthCache(qc);
		},
	});
};

/**
 * confirmLink - POST /auth/link/confirm
 *
 * OAuth 登录 409 LINK_CONFIRMATION_REQUIRED 后的密码确认绑定，
 * 成功即完成登录（session cookie 由响应下发）。
 */
export const confirmLink = (linkToken: string, password: string, csrfToken?: string) => {
	const token = csrfToken || getCSRFToken();
	return apiPost<LoginResponse>(
		"/auth/link/confirm",
		{ link_token: linkToken, password },
		{
			headers: token ? { [CSRF_HEADER]: token } : undefined,
			__skipAuthDialog: true,
		},
	);
};

/**
 * useConfirmLinkMutation - OAuth 绑定确认
 */
export const useConfirmLinkMutation = (csrfToken?: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: { linkToken: string; password: string }) =>
			confirmLink(input.linkToken, input.password, csrfToken),
		onSuccess: () => refreshAuthCache(qc),
	});
};

/**
 * bindConnection - POST /auth/connections/{provider}（登录态绑定 OAuth）
 */
export const bindConnection = (
	provider: "google" | "github",
	credential: string,
	csrfToken?: string,
) => {
	const token = csrfToken || getCSRFToken();
	return apiPost<BindingsDTO>(
		`/auth/connections/${provider}`,
		{
			credential: provider === "google" ? credential : undefined,
			code: provider === "github" ? credential : undefined,
		},
		{
			headers: token ? { [CSRF_HEADER]: token } : undefined,
			__skipAuthDialog: true,
		},
	);
};

/**
 * useBindConnectionMutation - 设置页绑定 OAuth
 */
export const useBindConnectionMutation = (csrfToken?: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: { provider: "google" | "github"; credential: string }) =>
			bindConnection(input.provider, input.credential, csrfToken),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: authKeys.me() });
		},
	});
};

/**
 * useUnbindConnectionMutation - DELETE /auth/connections/{provider}
 */
export const useUnbindConnectionMutation = (csrfToken?: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (provider: "google" | "github") =>
			apiDelete<BindingsDTO>(`/auth/connections/${provider}`, {
				headers:
					csrfToken || getCSRFToken()
						? { [CSRF_HEADER]: csrfToken || getCSRFToken() }
						: undefined,
			}),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: authKeys.me() });
		},
	});
};

/**
 *
 * 后端始终返回成功以防邮箱枚举，调用方不应据响应判断邮箱是否存在。
 *
 * @returns POST / auth / forgot - password，成功 data 为 null
 */
export const useForgotPassword = () =>
	useMutation({
		mutationFn: (body: ForgotPasswordRequest) =>
			// 公开接口，无需登录；401/403 是业务结果，不触发登录弹窗
			apiPost<MessageResponse>("/auth/forgot-password", body, { __skipAuthDialog: true }),
	});

/**
 * useResetPassword - 用验证码重置密码
 *
 * @returns POST /auth/reset-password，成功 data 为 null
 */
export const useResetPassword = () =>
	useMutation({
		mutationFn: (body: ResetPasswordRequest) =>
			apiPost<MessageResponse>("/auth/reset-password", body, { __skipAuthDialog: true }),
	});

/**
 * useLogout - 登出并清除客户端状态
 *
 * 后端会清除 session cookie。onSuccess 把 me 缓存置为 null（不移除），
 * 让 useMe 订阅者立即翻回未登录态，同时避免 removeQueries 导致观察者重新创建
 * 并发起 fetch → 401。
 *
 * @returns POST /auth/logout，成功 data 为 null
 */
export const useLogout = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: () =>
			apiPost<MessageResponse>("/auth/logout", undefined, { __skipAuthDialog: true }),
		onSuccess: () => {
			// 复用 clearAuthCache（与 401 拦截器同一逻辑）：me 置 null + csrf 移除。
			// 不能用 invalidate/remove——会触发 refetch，cookie 已被后端清除 → 401 弹窗。
			// setQueryData(null) 配合 useMe 的 staleTime: Infinity 阻止自动重试。
			clearAuthCache(qc);
			// 清除会话活跃标志（守卫据此允许踢人/跳登录）
			clearSessionActive();
		},
	});
};

/**
 * 省略的字段保留原值；成功后合并当前用户缓存并刷新对应公开资料。
 */
export const useUpdateProfile = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: UpdateProfileRequest) => apiPatch<UpdatedProfile>("/auth/profile", body),
		onSuccess: async (data) => {
			const previousUsername = qc.getQueryData<UserDTO | null>(authKeys.me())?.username;
			qc.setQueryData<UserDTO | null>(authKeys.me(), (old) =>
				old ? { ...old, ...data } : old,
			);
			if (previousUsername && previousUsername !== data.username) {
				const oldProfileKey = userKeys.profile(previousUsername);
				await qc.cancelQueries({ queryKey: oldProfileKey, exact: true });
				qc.removeQueries({ queryKey: oldProfileKey, exact: true });
			}
			await qc.invalidateQueries({ queryKey: userKeys.profile(data.username), exact: true });
		},
	});
};

/**
 * useChangePassword - 修改当前用户密码
 *
 * 成功后后端建议重新登录，onSuccess 失效 me 缓存以便上层跳转登录页。
 *
 * @returns PATCH /auth/password，成功 data 为 null
 */
export const useChangePassword = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: ChangePasswordRequest) =>
			apiPatch<MessageResponse>("/auth/password", body),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: authKeys.me() });
		},
	});
};

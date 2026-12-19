import { settingsKeys as publicSettingsKeys } from "@features/settings/api/keys";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
	AboutSettingsDTO,
	AuthSettingsDTO,
	GeneralSettingsDTO,
	GithubSettingsDTO,
	LlmSettingsDTO,
	OAuthCredentialsInput,
	ProfileSettingsDTO,
	WindowSettingsDTO,
} from "../model/types";
import * as api from "./client";
import { settingsKeys } from "./keys";

/**
 * admin-settings 分组 hooks —— 7 组独立 query/mutation。
 *
 * 每组 useXxx 读 GET /admin/settings/{group}，useUpdateXxx 调 PUT 同路径。
 * mutation 成功用返回的最新配置直接覆盖本组缓存（setQueryData），避免二次请求；
 * 因 queryKey 各组独立，不会互相覆盖，消除回填竞态。
 */

// ---- 基础信息组 ----
export const useGeneralSettings = () =>
	useQuery({ queryKey: settingsKeys.general(), queryFn: api.getGeneral });
export const useUpdateGeneral = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: Partial<GeneralSettingsDTO>) => api.updateGeneral(body),
		onSuccess: (data, body) => {
			qc.setQueryData(settingsKeys.general(), data);
			void qc.invalidateQueries({ queryKey: publicSettingsKeys.public() });
			if (body.overview_view_goal !== undefined) {
				void qc.invalidateQueries({
					predicate: (query) => query.meta?.overviewStats === true,
				});
			}
			toast.success("站点设置已保存");
		},
		onError: (e: Error) => toast.error(`保存失败：${e.message}`),
	});
};

// ---- 认证组 ----
export const useAuthSettings = () =>
	useQuery({ queryKey: settingsKeys.auth(), queryFn: api.getAuth });
export const useUpdateAuth = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: Partial<AuthSettingsDTO>) => api.updateAuth(body),
		onSuccess: (data) => {
			qc.setQueryData(settingsKeys.auth(), data);
			// 公开设置里带着邀请注册开关，注册页据此决定是否显示表单
			void qc.invalidateQueries({ queryKey: publicSettingsKeys.public() });
			toast.success("站点设置已保存");
		},
		onError: (e: Error) => toast.error(`保存失败：${e.message}`),
	});
};

// ---- GitHub 组 ----
export const useGithubSettings = () =>
	useQuery({ queryKey: settingsKeys.github(), queryFn: api.getGithub });
export const useUpdateGithub = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: Partial<GithubSettingsDTO>) => api.updateGithub(body),
		onSuccess: (data) => {
			qc.setQueryData(settingsKeys.github(), data);
			toast.success("站点设置已保存");
		},
		onError: (e: Error) => toast.error(`保存失败：${e.message}`),
	});
};

// ---- 关于博主组 ----
export const useProfileSettings = () =>
	useQuery({ queryKey: settingsKeys.profile(), queryFn: api.getProfile });
export const useUpdateProfile = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: Partial<ProfileSettingsDTO>) => api.updateProfile(body),
		onSuccess: (data) => {
			qc.setQueryData(settingsKeys.profile(), data);
			toast.success("站点设置已保存");
		},
		onError: (e: Error) => toast.error(`保存失败：${e.message}`),
	});
};

// ---- 关于页区块配置组 ----
export const useAboutSettings = () =>
	useQuery({ queryKey: settingsKeys.about(), queryFn: api.getAbout });
export const useUpdateAbout = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: Partial<AboutSettingsDTO>) => api.updateAbout(body),
		onSuccess: (data) => {
			qc.setQueryData(settingsKeys.about(), data);
			toast.success("站点设置已保存");
		},
		onError: (e: Error) => toast.error(`保存失败：${e.message}`),
	});
};

// ---- LLM 组 ----
export const useLlmSettings = () => useQuery({ queryKey: settingsKeys.llm(), queryFn: api.getLlm });
export const useUpdateLlm = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: Partial<LlmSettingsDTO>) => api.updateLlm(body),
		onSuccess: (data) => {
			qc.setQueryData(settingsKeys.llm(), data);
			toast.success("站点设置已保存");
		},
		onError: (e: Error) => toast.error(`保存失败：${e.message}`),
	});
};

// ---- OAuth 凭据（env 域，独立端点） ----
export const useOAuthStatus = () =>
	useQuery({ queryKey: settingsKeys.oauth(), queryFn: api.getOAuthStatus });
export const useUpdateOAuthCredentials = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: OAuthCredentialsInput) => api.updateOAuthCredentials(body),
		onSuccess: (data) => {
			// 覆盖 status 缓存的 provider 部分（enabled 开关字段保持）
			qc.setQueryData<
				Partial<{
					google: typeof data.google;
					github: typeof data.github;
					persisted: boolean;
				}>
			>(settingsKeys.oauth(), (prev) => ({ ...(prev ?? {}), ...data }));
			toast.success(
				data.persisted ? "OAuth 凭据已保存" : "OAuth 凭据已保存（未落盘，重启后失效）",
			);
		},
		onError: (e: Error) => toast.error(`保存失败：${e.message}`),
	});
};

export const useVerifyOAuth = () => {
	return useMutation({
		mutationFn: (provider: string) => api.verifyOAuthCredentials(provider),
		onError: (e: Error) => toast.error(`检测失败：${e.message}`),
	});
};

// ---- 窗 ----
export const useWindowSettings = () =>
	useQuery({ queryKey: settingsKeys.window(), queryFn: api.getWindowSettings });
export const useUpdateWindowSettings = () => {
	const qc = useQueryClient();
	return useMutation({
		// 后端整体替换：缺省的城市视为清除，缺省的槽位视为改回默认景
		mutationFn: (body: Partial<WindowSettingsDTO>) =>
			api.updateWindowSettings({
				city: body.city ?? null,
				photos: { clear: "", cloudy: "", rain: "", snow: "", night: "", ...body.photos },
			}),
		onSuccess: (data) => {
			qc.setQueryData(settingsKeys.window(), data);
			toast.success("窗的设置已保存");
		},
		onError: (e: Error) => toast.error(`保存失败：${e.message}`),
	});
};

/**
 * 按名称搜索城市。
 *
 * @remarks 空串不发请求；调用方负责防抖。
 */
export const useWindowCitySearch = (q: string) =>
	useQuery({
		queryKey: settingsKeys.windowCities(q),
		queryFn: () => api.searchWindowCities(q),
		enabled: q.length > 0,
		staleTime: 60 * 60_000,
		retry: false,
	});

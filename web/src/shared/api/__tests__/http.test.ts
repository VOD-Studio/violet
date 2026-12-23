import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../error";
import { createHttpClient } from "../http";
import { useLoginDialogStore } from "../login-dialog-store";
import { clearSessionActive, markSessionActive, useSessionStore } from "../session";
import { registerSessionExpiredHandler } from "../session-expired";

function rejectWith401(config: InternalAxiosRequestConfig) {
	return Promise.reject(
		new AxiosError(
			"Request failed with status code 401",
			"ERR_BAD_REQUEST",
			config,
			{},
			{
				status: 401,
				statusText: "Unauthorized",
				headers: {},
				config,
				data: { error: "UNAUTHORIZED", message: "登录状态已过期" },
			},
		),
	);
}

describe("http 401 拦截器", () => {
	beforeEach(() => {
		useSessionStore.setState({ sessionActive: false, sessionVersion: 0 });
		useLoginDialogStore.setState({ isOpen: false });
		registerSessionExpiredHandler(() => {});
	});

	it("游客收到 401 时保留错误，但不弹窗或触发会话过期", async () => {
		const onExpired = vi.fn();
		registerSessionExpiredHandler(onExpired);
		const client = createHttpClient();
		client.defaults.adapter = rejectWith401;

		await expect(client.get("/chat/conversations")).rejects.toMatchObject({ status: 401 });

		expect(useLoginDialogStore.getState().isOpen).toBe(false);
		expect(onExpired).not.toHaveBeenCalled();
	});

	it("已登录会话收到 401 时弹窗并清缓存，但保持 sessionActive 供原地重登", async () => {
		markSessionActive();
		const onExpired = vi.fn();
		registerSessionExpiredHandler(onExpired);
		const client = createHttpClient();
		client.defaults.adapter = rejectWith401;

		await expect(client.get("/chat/conversations")).rejects.toBeInstanceOf(ApiError);

		expect(useLoginDialogStore.getState().isOpen).toBe(true);
		expect(onExpired).toHaveBeenCalledOnce();
		expect(useSessionStore.getState().sessionActive).toBe(true);
	});

	it("请求未返回时退出登录，迟到的 401 不重新打开弹窗", async () => {
		markSessionActive();
		const onExpired = vi.fn();
		registerSessionExpiredHandler(onExpired);
		const client = createHttpClient();
		let notifyStarted!: () => void;
		let respond!: () => void;
		const started = new Promise<void>((resolve) => {
			notifyStarted = resolve;
		});
		const response = new Promise<void>((resolve) => {
			respond = resolve;
		});
		client.defaults.adapter = async (config) => {
			notifyStarted();
			await response;
			return rejectWith401(config);
		};

		const request = client.get("/chat/conversations");
		const rejection = expect(request).rejects.toMatchObject({ status: 401 });
		await started;
		clearSessionActive();
		respond();
		await rejection;

		expect(useLoginDialogStore.getState().isOpen).toBe(false);
		expect(onExpired).not.toHaveBeenCalled();
	});

	it("__skipAuthDialog 的 401 不弹窗不触发 onSessionExpired", async () => {
		markSessionActive();
		const onExpired = vi.fn();
		registerSessionExpiredHandler(onExpired);
		const client = createHttpClient();
		client.defaults.adapter = rejectWith401;

		await expect(client.get("/auth/me", { __skipAuthDialog: true })).rejects.toBeInstanceOf(
			ApiError,
		);

		expect(useLoginDialogStore.getState().isOpen).toBe(false);
		expect(onExpired).not.toHaveBeenCalled();
	});
});

describe("http 二进制响应", () => {
	it("Blob 下载不经过 JSON 信封解包", async () => {
		const client = createHttpClient();
		const blob = new Blob(["violet backup"], { type: "application/sql" });
		client.defaults.adapter = async (config) => ({
			data: blob,
			status: 200,
			statusText: "OK",
			headers: { "content-type": "application/sql" },
			config,
		});

		const response = await client.get("/admin/system/backups/example.sql/download", {
			responseType: "blob",
		});

		expect(response.data).toBe(blob);
	});

	it("Blob 下载错误保留后端错误码和诊断消息", async () => {
		const client = createHttpClient();
		client.defaults.adapter = async (config) =>
			Promise.reject(
				new AxiosError(
					"Request failed with status code 400",
					"ERR_BAD_REQUEST",
					config,
					{},
					{
						status: 400,
						statusText: "Bad Request",
						headers: { "content-type": "application/json" },
						config,
						data: new Blob(
							[
								JSON.stringify({
									error: "VALIDATION_ERROR",
									message: "导出查询必须是单条只读 SQL",
								}),
							],
							{ type: "application/json" },
						),
					},
				),
			);

		await expect(
			client.post("/admin/system/export", {}, { responseType: "blob" }),
		).rejects.toMatchObject({
			code: "VALIDATION_ERROR",
			message: "导出查询必须是单条只读 SQL",
			status: 400,
		});
	});
});

describe("http 超时", () => {
	it("超时显示中文原因，不把 axios 的英文消息交给界面", async () => {
		const client = createHttpClient();
		client.defaults.adapter = async (config) =>
			Promise.reject(new AxiosError("timeout of 15000ms exceeded", "ECONNABORTED", config));
		await expect(client.post("/posts", {})).rejects.toMatchObject({
			code: "NETWORK_ERROR",
			message: "请求超时，请稍后重试",
		});
	});
});

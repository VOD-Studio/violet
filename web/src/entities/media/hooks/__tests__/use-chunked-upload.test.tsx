/// <reference lib="es2024.promise" />

import { webcrypto } from "node:crypto";
import { useChunkedUpload } from "@entities/media/hooks/use-chunked-upload";
import { httpClient } from "@shared/api/http";
import { cleanup, renderHook } from "@testing-library/react";
import { AxiosError, CanceledError, type InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const originalAdapter = httpClient.defaults.adapter;
const success = (config: InternalAxiosRequestConfig, data: unknown) => ({
	config,
	data: { data },
	status: 200,
	statusText: "OK",
	headers: {},
});

beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => {
	cleanup();
	httpClient.defaults.adapter = originalAdapter;
	vi.unstubAllGlobals();
});

describe("真实分片请求编排", () => {
	it("秒传提交文件哈希与用途，仅请求初始化即返回正式文件和完整进度", async () => {
		const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
			expect(config.method).toBe("post");
			expect(config.url).toBe("/uploads");
			expect(JSON.parse(config.data)).toEqual({
				clientUploadId: expect.any(String),
				fileName: "source.png",
				fileSize: 3,
				fileHash: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
				mimeType: "image/png",
				chunkSize: 1024 * 1024,
				purpose: "post",
			});
			return success(config, { instant: true, file_id: "existing", url: "/existing.png" });
		});
		httpClient.defaults.adapter = adapter;
		const { result } = renderHook(() =>
			useChunkedUpload({ purpose: "post", chunkSize: 1024 * 1024 }),
		);
		const source = new File(["abc"], "source.png", { type: "image/png" });
		const onProgress = vi.fn();
		await expect(result.current.uploadFile(source, { onProgress })).resolves.toEqual({
			file_id: "existing",
			url: "/existing.png",
		});
		expect(adapter).toHaveBeenCalledTimes(1);
		expect(onProgress).toHaveBeenCalledWith({ uploaded: 3, total: 3, percent: 100 });
	});

	it("单项恢复采用服务端分片大小并跳过已上传分片", async () => {
		let uploadId = "";
		const chunks: { index: number; size: number }[] = [];
		let failed = false;
		let completeCount = 0;
		httpClient.defaults.adapter = async (config) => {
			if (config.url === "/uploads") {
				const body = JSON.parse(config.data);
				uploadId = body.clientUploadId;
				return success(config, {
					instant: false,
					upload_id: body.clientUploadId,
					chunk_size: 2,
					total_chunks: 3,
					uploaded_chunks: failed ? [0, 1] : [0],
				});
			}
			if (config.method === "get" && config.url === `/uploads/${uploadId}`) {
				return success(config, {
					instant: false,
					upload_id: uploadId,
					chunk_size: 2,
					total_chunks: 3,
					uploaded_chunks: [0, 1],
				});
			}
			if (config.url?.includes("/chunks/")) {
				const index = Number(config.url.split("/").at(-1));
				chunks.push({ index, size: config.data.byteLength });
				if (index === 2 && !failed) {
					failed = true;
					throw new AxiosError(
						"限流",
						"ERR_BAD_REQUEST",
						config,
						{},
						{
							config,
							status: 429,
							statusText: "限流",
							headers: { "retry-after": "1" },
							data: { error: "RATE_LIMITED", message: "等待" },
						},
					);
				}
				return success(config, null);
			}
			if (config.url?.endsWith("/complete")) {
				completeCount++;
				return success(config, { file_id: "file", url: "/file.png" });
			}
			throw new Error(`非预期请求 ${config.url}`);
		};
		const { result } = renderHook(() => useChunkedUpload());
		const source = new File(["abcde"], "source.png", { type: "image/png" });
		await expect(result.current.uploadFile(source)).rejects.toMatchObject({ status: 429 });
		const onProgress = vi.fn();
		await expect(result.current.uploadFile(source, { onProgress })).resolves.toMatchObject({
			file_id: "file",
		});
		expect(chunks).toEqual([
			{ index: 1, size: 2 },
			{ index: 2, size: 1 },
			{ index: 2, size: 1 },
		]);
		expect(onProgress).toHaveBeenCalledWith({ uploaded: 4, total: 5, percent: 80 });
		expect(completeCount).toBe(1);
	});

	it("每窗口只有一个写额度时，恢复仍能依次完成分片和合并", async () => {
		let remainingWrites = 0;
		let uploadId = "";
		const chunks = new Map<number, string>();
		const status = () => ({
			instant: false,
			upload_id: uploadId,
			chunk_size: 2,
			total_chunks: 3,
			uploaded_chunks: [...chunks.keys()],
		});
		httpClient.defaults.adapter = async (config) => {
			if (config.method === "get") return success(config, status());
			if (remainingWrites === 0) {
				throw new AxiosError(
					"限流",
					"ERR_BAD_REQUEST",
					config,
					{},
					{
						config,
						status: 429,
						statusText: "Too Many Requests",
						headers: { "retry-after": "1" },
						data: { error: "RATE_LIMITED", message: "等待下一窗口" },
					},
				);
			}
			remainingWrites--;
			if (config.url === "/uploads") {
				uploadId = JSON.parse(config.data).clientUploadId;
				return success(config, status());
			}
			if (config.url?.includes("/chunks/")) {
				const index = Number(config.url.split("/").at(-1));
				chunks.set(index, new TextDecoder().decode(config.data));
				return success(config, null);
			}
			if (config.url?.endsWith("/complete") && chunks.size === 3) {
				return success(config, { file_id: "completed", url: "/complete.txt" });
			}
			throw new Error(`非预期请求 ${config.url}`);
		};
		const { result } = renderHook(() => useChunkedUpload());
		const source = new File(["abcde"], "source.txt");
		let completed: unknown;
		for (let window = 0; window < 5; window++) {
			remainingWrites = 1;
			completed = await result.current.uploadFile(source).catch((error: unknown) => {
				expect(error).toMatchObject({ status: 429 });
				return undefined;
			});
		}
		expect(completed).toMatchObject({ file_id: "completed" });
		expect(
			[...chunks.entries()]
				.sort(([a], [b]) => a - b)
				.map(([, data]) => data)
				.join(""),
		).toBe("abcde");
	});

	it.each([
		false,
		true,
	])("取消初始化丢失响应时仍清理稳定ID，已合并=%s按真实结果返回", async (completed) => {
		const started = Promise.withResolvers<void>();
		let token = "";
		let cancelURL = "";
		httpClient.defaults.adapter = async (config) => {
			if (config.method === "delete") {
				cancelURL = config.url ?? "";
				expect(config.signal).toBeUndefined();
				return success(
					config,
					completed
						? { completed: true, file: { file_id: "merged", url: "/merged.png" } }
						: { completed: false },
				);
			}
			token = JSON.parse(config.data).clientUploadId;
			const response = Promise.withResolvers<never>();
			config.signal?.addEventListener?.(
				"abort",
				() => response.reject(new CanceledError("取消", config)),
				{ once: true },
			);
			started.resolve();
			return response.promise;
		};
		const { result } = renderHook(() => useChunkedUpload());
		const controller = new AbortController();
		const upload = result.current.uploadFile(new File(["abc"], "source.png"), {
			signal: controller.signal,
		});
		const assertion = completed
			? expect(upload).resolves.toMatchObject({ file_id: "merged" })
			: expect(upload).rejects.toMatchObject({ name: "AbortError" });
		await started.promise;
		controller.abort();
		await assertion;
		expect(cancelURL).toBe(`/uploads/${token}`);
	});

	it("慢线路只要还有进展就不超时，停住一分钟才报错并退回未保存的进度", async () => {
		const sending = Promise.withResolvers<InternalAxiosRequestConfig>();
		httpClient.defaults.adapter = async (config) => {
			if (config.url === "/uploads") {
				return success(config, {
					instant: false,
					upload_id: "slow",
					chunk_size: 100,
					total_chunks: 1,
					uploaded_chunks: [],
				});
			}
			return new Promise((_, reject) => {
				config.signal?.addEventListener?.("abort", () =>
					reject(new CanceledError("取消", config)),
				);
				sending.resolve(config);
			});
		};
		const { result } = renderHook(() => useChunkedUpload());
		const onProgress = vi.fn();
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			const upload = result.current.uploadFile(new File(["x".repeat(100)], "slow.png"), {
				onProgress,
			});
			const settled = vi.fn();
			upload.then(settled, settled);
			const config = await sending.promise;
			const send = config.onUploadProgress as unknown as (event: { loaded: number }) => void;
			for (const loaded of [20, 40, 60]) {
				await vi.advanceTimersByTimeAsync(50_000);
				send({ loaded });
			}
			expect(settled).not.toHaveBeenCalled();
			expect(onProgress).toHaveBeenLastCalledWith({ uploaded: 60, total: 100, percent: 60 });
			await vi.advanceTimersByTimeAsync(60_000);
			await expect(upload).rejects.toMatchObject({
				code: "NETWORK_ERROR",
				message: "上传超时，请检查网络后重试",
			});
			expect(onProgress).toHaveBeenLastCalledWith({ uploaded: 0, total: 100, percent: 0 });
		} finally {
			vi.useRealTimers();
		}
	});

	it("哈希读取前取消不发起网络写入", async () => {
		const adapter = vi.fn();
		httpClient.defaults.adapter = adapter;
		const { result } = renderHook(() => useChunkedUpload());
		const controller = new AbortController();
		controller.abort();
		await expect(
			result.current.uploadFile(new File(["abc"], "source.png"), {
				signal: controller.signal,
			}),
		).rejects.toMatchObject({ name: "AbortError" });
		expect(adapter).not.toHaveBeenCalled();
	});
});

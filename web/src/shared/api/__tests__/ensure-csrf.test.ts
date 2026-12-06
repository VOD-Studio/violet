import { afterEach, describe, expect, it, vi } from "vitest";
import * as csrf from "../csrf";
import { httpClient } from "../http";
import { ensureCSRFToken } from "../request";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("ensureCSRFToken", () => {
	it("已有 CSRF Cookie 时直接返回，不发请求", async () => {
		vi.spyOn(csrf, "getCSRFToken").mockReturnValue("existing-token");
		const getSpy = vi.spyOn(httpClient, "get");

		await ensureCSRFToken();

		expect(getSpy).not.toHaveBeenCalled();
	});

	it("缺少 CSRF Cookie 时并发调用仅发一次 GET /auth/csrf-token", async () => {
		let cookie = "";
		vi.spyOn(csrf, "getCSRFToken").mockImplementation(() => cookie);
		const deferred = Promise.withResolvers<{ data: { data: { csrf_token: string } } }>();
		const getSpy = vi
			.spyOn(httpClient, "get")
			.mockReturnValue(deferred.promise as ReturnType<typeof httpClient.get>);

		const first = ensureCSRFToken();
		const second = ensureCSRFToken();
		expect(getSpy).toHaveBeenCalledTimes(1);
		expect(getSpy).toHaveBeenCalledWith("/auth/csrf-token", undefined);

		cookie = "fresh-token";
		deferred.resolve({ data: { data: { csrf_token: "fresh-token" } } });
		await Promise.all([first, second]);

		await ensureCSRFToken();
		expect(getSpy).toHaveBeenCalledTimes(1);
	});

	it("获取失败后清理在途状态，后续调用可重试", async () => {
		vi.spyOn(csrf, "getCSRFToken").mockReturnValue("");
		const getSpy = vi
			.spyOn(httpClient, "get")
			.mockRejectedValueOnce(new Error("network down"))
			.mockResolvedValueOnce({
				data: { data: { csrf_token: "retried-token" } },
			} as Awaited<ReturnType<typeof httpClient.get>>);

		await expect(ensureCSRFToken()).rejects.toThrow("network down");
		await ensureCSRFToken();

		expect(getSpy).toHaveBeenCalledTimes(2);
	});
});

import * as request from "@shared/api/request";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildResumeShareURL, verifySharedResumePasscode } from "../api/client";
import { resumeKeys } from "../api/keys";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("resume share entity helpers", () => {
	it("builds absolute share URL when origin is provided", () => {
		expect(buildResumeShareURL("abc_123-XYZ", "https://xunrua.top/")).toBe(
			"https://xunrua.top/r/abc_123-XYZ",
		);
	});

	it("encodes unsafe characters and falls back to relative path without origin", () => {
		expect(buildResumeShareURL("tok/1?x=2", "")).toBe("/r/tok%2F1%3Fx%3D2");
	});

	it("produces distinct query keys for shares list and shared token view", () => {
		expect(resumeKeys.shares("res-1")).toEqual(["resumes", "mine", "shares", "res-1"]);
		expect(resumeKeys.sharedByToken("tok-1")).toEqual(["resumes", "shared", "tok-1"]);
	});

	it("ensures CSRF token before verifying shared resume passcode", async () => {
		const ensureSpy = vi.spyOn(request, "ensureCSRFToken").mockResolvedValue(undefined);
		const postSpy = vi.spyOn(request, "apiPost").mockResolvedValue({ verified: true });

		const result = await verifySharedResumePasscode("tok/1", "123456");

		expect(result).toEqual({ verified: true });
		expect(ensureSpy).toHaveBeenCalledTimes(1);
		expect(postSpy).toHaveBeenCalledWith(
			"/resumes/shared/tok%2F1/verify",
			{ passcode: "123456" },
			{ __skipAuthDialog: true },
		);
		expect(ensureSpy.mock.invocationCallOrder[0]).toBeLessThan(
			postSpy.mock.invocationCallOrder[0],
		);
	});

	it("aborts passcode verification when CSRF token bootstrap fails", async () => {
		vi.spyOn(request, "ensureCSRFToken").mockRejectedValue(new Error("csrf failed"));
		const postSpy = vi.spyOn(request, "apiPost");

		await expect(verifySharedResumePasscode("tok-1", "123456")).rejects.toThrow("csrf failed");
		expect(postSpy).not.toHaveBeenCalled();
	});
});

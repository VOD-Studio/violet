import { describe, expect, it } from "vitest";
import { buildResumeShareURL } from "../api/client";
import { resumeKeys } from "../api/keys";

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
});

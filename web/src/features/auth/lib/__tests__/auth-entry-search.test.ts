import { describe, expect, it } from "vitest";
import { parseAuthEntrySearch } from "../auth-entry-search";

describe("parseAuthEntrySearch", () => {
	it("保留站内回跳、邮箱与邀请令牌", () => {
		expect(
			parseAuthEntrySearch({ redirect: "/chat", email: "a@b.c", invite: " TOKEN " }),
		).toEqual({ redirect: "/chat", email: "a@b.c", invite: "TOKEN" });
	});

	it("丢掉空的或过长的邀请令牌", () => {
		expect(parseAuthEntrySearch({ invite: "   " })).toEqual({});
		expect(parseAuthEntrySearch({ invite: "x".repeat(129) })).toEqual({});
		expect(parseAuthEntrySearch({ invite: 42 })).toEqual({});
	});
});

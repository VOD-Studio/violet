import { describe, expect, it } from "vitest";
import {
	countTweetWeight,
	isTweetOverLimit,
	MAX_TWEET_WEIGHT,
	STANDARD_TWEET_WEIGHT,
	shouldCollapseTweet,
} from "../tweet-weight";

describe("countTweetWeight", () => {
	it("按 Twitter 权重统计中英文、URL 与自定义表情", () => {
		expect(countTweetWeight("   ")).toBe(0);
		expect(countTweetWeight("hello world")).toBe(11);
		expect(countTweetWeight("你好世界")).toBe(8);
		expect(countTweetWeight("  abc  ")).toBe(3);
		expect(countTweetWeight("https://rua.plus/")).toBe(23);
		expect(countTweetWeight(`https://example.com/${"a".repeat(200)}?q=1`)).toBe(23);
		expect(countTweetWeight("哈哈 [大笑:550e8400-e29b-41d4-a716-446655440000]!")).toBe(8);
		expect(countTweetWeight("👨‍👩‍👧‍👦")).toBe(2);
		expect(countTweetWeight("👩🏽‍⚕️")).toBe(2);
		expect(countTweetWeight("🏴󠁧󠁢󠁥󠁮󠁧󠁿")).toBe(2);
		expect(countTweetWeight("a\u200db")).toBe(3);
		expect(countTweetWeight("中\u200d文")).toBe(5);
		expect(countTweetWeight("😀\u200da")).toBe(4);
		expect(countTweetWeight("\ufe0f\ufe0f\ufe0f")).toBe(6);
		expect(countTweetWeight("🏽🏽")).toBe(4);
		expect(countTweetWeight("\u{e0067}\u{e0062}")).toBe(4);
		expect(countTweetWeight("❤️\ufe0f\ufe0f")).toBe(6);
		expect(countTweetWeight("a\ufe0f")).toBe(3);
		expect(countTweetWeight("👍🏽")).toBe(2);
		expect(countTweetWeight("🇯🇵")).toBe(2);
		expect(countTweetWeight("❤️")).toBe(2);
		expect(countTweetWeight("推".repeat(140))).toBe(STANDARD_TWEET_WEIGHT);
	});

	it("支持长推文并在上限外拦截", () => {
		expect(isTweetOverLimit("推".repeat(501))).toBe(false);
		expect(isTweetOverLimit("a".repeat(MAX_TWEET_WEIGHT))).toBe(false);
		expect(isTweetOverLimit("a".repeat(MAX_TWEET_WEIGHT + 1))).toBe(true);
	});

	it("超出标准 280 权重或 6 行时触发时间线折叠", () => {
		expect(shouldCollapseTweet("推".repeat(140))).toBe(false);
		expect(shouldCollapseTweet("推".repeat(141))).toBe(true);
		expect(shouldCollapseTweet("1\n2\n3\n4\n5\n6")).toBe(false);
		expect(shouldCollapseTweet("1\n2\n3\n4\n5\n6\n7")).toBe(true);
	});
});

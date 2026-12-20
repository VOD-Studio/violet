import type { Tweet } from "@entities/tweet/model/types";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { tweetKeys } from "../keys";
import { updateCachedTweet } from "../timeline-cache";

const tweet = (id: string, overrides: Partial<Tweet> = {}) =>
	({ id, is_liked: false, like_count: 1, ...overrides }) as Tweet;

describe("updateCachedTweet", () => {
	it("置顶卡片的缓存随点赞同步", () => {
		const qc = new QueryClient();
		qc.setQueryData(tweetKeys.pinned, tweet("pin"));
		updateCachedTweet(qc, "pin", (current) => ({ ...current, is_liked: true, like_count: 2 }));
		expect(qc.getQueryData<Tweet>(tweetKeys.pinned)).toMatchObject({
			is_liked: true,
			like_count: 2,
		});
	});

	it("改的不是置顶推文时置顶缓存不动", () => {
		const qc = new QueryClient();
		const pinned = tweet("pin");
		qc.setQueryData(tweetKeys.pinned, pinned);
		updateCachedTweet(qc, "other", (current) => ({ ...current, is_liked: true }));
		expect(qc.getQueryData(tweetKeys.pinned)).toBe(pinned);
	});
});

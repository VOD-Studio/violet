import type { Tweet } from "@entities/tweet/model/types";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TweetDetailSources } from "../TweetDetailSources";

vi.mock("../QuotedTweetCard", () => ({ QuotedTweetCard: () => <div>引用卡片</div> }));

const base = {
	id: "t",
	author: { id: "a", username: "a", avatar_url: "" },
	content: "引用",
	images: [],
	like_count: 0,
	is_liked: false,
	comment_count: 0,
	quote_count: 0,
	view_count: 0,
	created_at: "2026-12-19T00:00:00Z",
	link_cards: [],
	quote_of: "q",
} satisfies Tweet;

describe("TweetDetailSources", () => {
	it("被引用的推文已隐藏时显示内容不可见，删除时沿用删除文案", () => {
		const { rerender } = render(
			<TweetDetailSources tweet={{ ...base, quoted_hidden: true }} />,
		);
		expect(screen.getByText("内容不可见")).toBeTruthy();
		rerender(<TweetDetailSources tweet={base} />);
		expect(screen.queryByText("内容不可见")).toBeNull();
	});
});

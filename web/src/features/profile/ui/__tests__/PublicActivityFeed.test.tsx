import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PublicActivity } from "../../model/public-profile";
import { PublicActivityFeed } from "../PublicActivityFeed";

vi.mock("@tanstack/react-router", () => ({
	Link: ({
		to,
		params,
		...props
	}: React.ComponentProps<"a"> & { to: string; params: Record<string, string> }) => (
		<a {...props} href={to.replace(/\$(\w+)/, (_, key: string) => params[key])} />
	),
}));
vi.mock("@features/tweets/ui/TweetContent", () => ({
	default: ({ content }: { content: string }) => <p>{content}</p>,
}));

afterEach(cleanup);

const tweet: PublicActivity = {
	id: "t1",
	type: "tweet",
	title: "",
	body: "",
	selected_text: "",
	url: "/tweets/t1",
	cover_image: "",
	images: [],
	created_at: "2026-12-01T08:00:00Z",
};

it("标题和正文都没有的推文仍能点进去", () => {
	render(<PublicActivityFeed items={[tweet]} />);

	const links = screen.getAllByRole("link");
	expect(links).toHaveLength(1);
	expect(links[0].textContent).toBe("看原文");
	expect(links[0].getAttribute("href")).toBe("/tweets/t1");
});

it("有正文的推文只有盖住正文的那一个链接", () => {
	render(<PublicActivityFeed items={[{ ...tweet, body: "今天下雨" }]} />);

	expect(screen.getByText("今天下雨")).toBeTruthy();
	expect(screen.getAllByRole("link", { name: "看原文" })).toHaveLength(1);
});

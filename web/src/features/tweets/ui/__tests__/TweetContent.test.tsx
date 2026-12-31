import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TweetContent } from "../TweetContent";

afterEach(cleanup);

interface LinkProps extends ComponentProps<"a"> {
	to?: string;
	params?: Record<string, string>;
}

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, to, params, onClick, ...props }: LinkProps) => (
		<a
			href={to?.replace("$tag", params?.tag || "")}
			onClick={onClick}
			data-testid="hashtag-link"
			{...props}
		>
			{children}
		</a>
	),
}));

describe("TweetContent Component", () => {
	it("renders plain text without hashtags", () => {
		render(<TweetContent content="今天天气真不错" />);
		expect(screen.getByText("今天天气真不错")).toBeTruthy();
		expect(screen.queryByTestId("hashtag-link")).toBeNull();
	});

	it("parses hashtags into clickable links", () => {
		render(<TweetContent content="讨论一下 #Golang# 和 #React# 话题" />);
		expect(screen.getByText(/讨论一下/)).toBeTruthy();
		expect(screen.getByText(/和/)).toBeTruthy();
		expect(screen.getByText(/话题/)).toBeTruthy();

		const links = screen.getAllByTestId("hashtag-link");
		expect(links).toHaveLength(2);
		expect(links[0].textContent).toBe("#Golang#");
		expect(links[0].getAttribute("href")).toBe("/tweets/topics/Golang");
		expect(links[1].textContent).toBe("#React#");
		expect(links[1].getAttribute("href")).toBe("/tweets/topics/React");
	});

	it("renders inline emoji images when emote mapping is provided", () => {
		const emote = {
			"[doge]": { url: "https://emoji.test/doge.png" },
		};
		render(<TweetContent content="今天心情很好 [doge] 汪汪" emote={emote} />);
		expect(screen.getByText(/今天心情很好/)).toBeTruthy();
		expect(screen.getByText(/汪汪/)).toBeTruthy();

		const emojiImg = screen.getByAltText("[doge]");
		expect(emojiImg).toBeTruthy();
		expect(emojiImg.getAttribute("src")).toBe("https://emoji.test/doge.png");
	});

	it("handles hashtags and emojis coexisting in text", () => {
		const emote = {
			"[cat]": { url: "https://emoji.test/cat.png", size: 2 },
		};
		render(<TweetContent content="#猫咪# 来看可爱的小猫 [cat] 喵~" emote={emote} />);

		const link = screen.getByTestId("hashtag-link");
		expect(link.textContent).toBe("#猫咪#");

		const emojiImg = screen.getByAltText("[cat]");
		expect(emojiImg.getAttribute("src")).toBe("https://emoji.test/cat.png");
		expect(screen.getByText(/来看可爱的小猫/)).toBeTruthy();
	});
});

describe("TweetContent URL 链接", () => {
	function urlLinks() {
		return screen.getAllByRole("link").filter((a) => !a.hasAttribute("data-testid"));
	}

	it("URL 渲染为可点击外链（新标签 + 安全 rel）", () => {
		render(<TweetContent content="看这篇 https://example.com/a 很不错" />);
		const a = urlLinks()[0];
		expect(a.getAttribute("href")).toBe("https://example.com/a");
		expect(a.getAttribute("target")).toBe("_blank");
		expect(a.getAttribute("rel")).toBe("noopener noreferrer nofollow");
		expect(a.textContent).toBe("https://example.com/a");
	});

	it("URL 与话题、表情共存互不干扰", () => {
		render(<TweetContent content="#话题# 与 https://example.com/a#frag 并存 [doge]" />);
		expect(screen.getByTestId("hashtag-link").textContent).toBe("#话题#");
		const a = urlLinks()[0];
		expect(a.getAttribute("href")).toBe("https://example.com/a#frag");
	});

	it("超长 URL 截断显示但 href 完整", () => {
		const long = `https://example.com/${"x".repeat(100)}`;
		render(<TweetContent content={`链接 ${long} 结束`} />);
		const a = urlLinks()[0];
		expect(a.getAttribute("href")).toBe(long);
		expect(a.textContent).toContain("…");
		expect((a.textContent ?? "").length).toBeLessThan(long.length);
	});
});

describe("TweetContent 长推文折叠", () => {
	it("collapsible 开启且超出标准 280 权重时折叠并支持原地展开与收起", () => {
		const longText = "推".repeat(141);
		render(<TweetContent content={longText} collapsible />);
		const toggle = screen.getByRole("button", { name: "显示更多" });
		expect(toggle).toBeTruthy();
		fireEvent.click(toggle);
		expect(screen.getByRole("button", { name: "收起" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "收起" }));
		expect(screen.getByRole("button", { name: "显示更多" })).toBeTruthy();
	});

	it("未开启 collapsible 时不折叠", () => {
		render(<TweetContent content={"推".repeat(141)} />);
		expect(screen.queryByRole("button", { name: "显示更多" })).toBeNull();
	});
});

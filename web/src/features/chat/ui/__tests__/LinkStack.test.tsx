import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { classifyChatLink } from "../../lib/chat-links";
import { ChatLinkCards } from "../ChatLinkCards";

afterEach(cleanup);

function show(count: number, extra: string[] = []) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const urls = Array.from({ length: count }, (_, index) => `https://example.com/${index + 1}`);
	for (const [index, url] of urls.entries()) {
		client.setQueryData(["link-previews", url], {
			url,
			card: {
				url,
				title: `网页 ${index + 1}`,
				description: "",
				site_name: "站点",
				image_url: "",
			},
			pending: false,
		});
	}
	const links = [...urls, ...extra].flatMap((url) => classifyChatLink(url) ?? []);
	return render(
		<QueryClientProvider client={client}>
			<ChatLinkCards links={links} />
		</QueryClientProvider>,
	);
}

const topCard = () => document.querySelector("[data-deck-top]");

describe("多个链接", () => {
	it("两个各占一行，点开原网页", () => {
		show(2);
		expect(document.querySelector("[data-chat-link-deck]")).toBeNull();
		expect(screen.getByRole("link", { name: /网页 2/ }).getAttribute("href")).toBe(
			"https://example.com/2",
		);
	});

	it("三个起叠成一摞，方向键翻看，只有最上面一张能操作", async () => {
		show(3);
		expect(topCard()?.textContent).toContain("网页 1");
		expect(document.querySelectorAll("[data-chat-link-deck] > [inert]")).toHaveLength(2);
		const link = topCard()?.querySelector("a");
		if (!link) throw new Error("最上面一张没有链接");
		fireEvent.keyDown(link, { key: "ArrowRight" });
		expect(topCard()?.textContent).toContain("网页 2");
		expect(screen.getByText("2 / 3")).toBeTruthy();
		await expect.poll(() => document.activeElement?.textContent).toContain("网页 2");
	});

	it("编辑消息减少链接后，从第一张重新翻", () => {
		const card = (count: number) => (
			<QueryClientProvider client={new QueryClient()}>
				<ChatLinkCards
					links={Array.from(
						{ length: count },
						(_, index) => classifyChatLink(`https://example.com/${index + 1}`) ?? [],
					).flat()}
				/>
			</QueryClientProvider>
		);
		const { rerender } = render(card(4));
		for (const _ of [1, 2, 3]) {
			const link = topCard()?.querySelector("a");
			if (!link) throw new Error("最上面一张没有链接");
			fireEvent.keyDown(link, { key: "ArrowRight" });
		}
		expect(screen.getByText("4 / 4")).toBeTruthy();
		rerender(card(3));
		expect(screen.getByText("1 / 3")).toBeTruthy();
		expect(topCard()).not.toBeNull();
	});

	it("拖动后松手不打开链接", () => {
		show(3);
		const link = topCard()?.querySelector("a");
		const deck = document.querySelector<HTMLElement>("[data-chat-link-deck]");
		if (!link || !deck) throw new Error("没有叠成一摞");
		deck.setPointerCapture = () => {};
		deck.hasPointerCapture = () => true;
		const pointer = { pointerId: 1, isPrimary: true, button: 0, clientY: 10 };
		fireEvent.pointerDown(link, { ...pointer, clientX: 300 });
		fireEvent.pointerMove(deck, { ...pointer, clientX: 290 });
		fireEvent.pointerMove(deck, { ...pointer, clientX: 270 });
		fireEvent.pointerUp(deck, { ...pointer, clientX: 270 });
		expect(fireEvent.click(link), "拖动之后的那次点击被拦下").toBe(false);
		expect(fireEvent.click(link)).toBe(true);
	});

	it("铺开先显示六个，其余再展开，可以收回", () => {
		show(8);
		fireEvent.click(screen.getByRole("button", { name: "铺开 8 个" }));
		expect(screen.getAllByRole("link")).toHaveLength(6);
		fireEvent.click(screen.getByRole("button", { name: "还有 2 个" }));
		expect(screen.getAllByRole("link")).toHaveLength(8);
		fireEvent.click(screen.getByRole("button", { name: "收成一摞" }));
		expect(topCard()?.textContent).toContain("网页 1");
	});

	it("需要在卡片上操作的链接不进这一摞", () => {
		const { container } = show(3, [
			`${window.location.origin}/#mofubot-app=${encodeURIComponent("/demo/panel")}`,
		]);
		const app = container.querySelector('[data-chat-link-kind="mofubot-app"]');
		expect(app).not.toBeNull();
		expect(app?.closest("[data-chat-link-deck]")).toBeNull();
		expect(screen.getByText("1 / 3")).toBeTruthy();
	});
});

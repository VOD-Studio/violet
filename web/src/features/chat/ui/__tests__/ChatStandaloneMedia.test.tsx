import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChatStandaloneMedia } from "../ChatStandaloneMedia";

const media = {
	id: "m1",
	url: "/api/v1/chat/conversations/c/messages/m/federated-media/m1",
	mime_type: "image/png",
	size: 10,
};

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

it("图片加载失败会自动再试，都不成功才提示重试", () => {
	const onImage = vi.fn();
	render(
		<ChatStandaloneMedia layout={{ kind: "image", media }} mine={false} onImage={onImage} />,
	);
	const first = screen.getByRole("img");
	fireEvent.error(first);
	act(() => vi.advanceTimersByTime(1500));
	const second = screen.getByRole("img");
	expect(second).not.toBe(first);
	fireEvent.click(screen.getByRole("button", { name: "查看图片" }));
	expect(onImage).toHaveBeenCalledOnce();

	for (const delay of [5000, 15000]) {
		fireEvent.error(screen.getByRole("img"));
		act(() => vi.advanceTimersByTime(delay));
	}
	fireEvent.error(screen.getByRole("img"));
	expect(screen.queryByRole("img")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "图片没加载出来，点击重试" }));
	expect(screen.getByRole("img").getAttribute("src")).toBe(media.url);
	expect(onImage).toHaveBeenCalledOnce();
});

it("没有宽高的图片先占好位置，加载后按实际比例显示，再次出现时直接用它", () => {
	const unsized = { ...media, url: `${media.url}-unsized` };
	const show = () =>
		render(
			<ChatStandaloneMedia
				layout={{ kind: "image", media: unsized }}
				mine={false}
				onImage={vi.fn()}
			/>,
		);
	const { unmount } = show();
	const image = screen.getByRole("img");
	expect(image.style.height).toBe("216px");
	expect(image.className).toContain("opacity-0");

	Object.defineProperty(image, "naturalWidth", { value: 600 });
	Object.defineProperty(image, "naturalHeight", { value: 1200 });
	fireEvent.load(image);
	expect([image.style.width, image.style.height]).toEqual(["180px", "360px"]);
	expect(image.className).not.toContain("opacity-0");

	unmount();
	show();
	expect(screen.getByRole("img").style.height).toBe("360px");
});

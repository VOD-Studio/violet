import { act, cleanup, render, screen } from "@testing-library/react";
import { useMemo, useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../model/types";
import { useMessageDissolve } from "../use-message-dissolve";

const message: ChatMessage = {
	id: "m1",
	conversation_id: "c1",
	sender: { id: "u1", username: "a", display_name: "A", avatar_url: "" },
	type: "text",
	content: "晚安",
	reactions: [],
	is_deleted: false,
	created_at: "2026-11-16T08:00:00Z",
};
const deleted: ChatMessage = { ...message, content: "", is_deleted: true };

function Row({ message: incoming }: { message: ChatMessage }) {
	const ref = useRef<HTMLElement>(null);
	const list = useMemo(() => [incoming], [incoming]);
	const [shown] = useMessageDissolve(list, () => ref.current);
	return (
		<article ref={ref}>
			<div data-chat-message-body>
				<p style={{ backgroundColor: "black" }}>
					{shown.is_deleted ? "已删除" : shown.content}
				</p>
			</div>
		</article>
	);
}

let reduced = false;
let onScreen = true;

beforeEach(() => {
	vi.useFakeTimers();
	reduced = false;
	onScreen = true;
	vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 80, 20));
	const context = { clearRect() {}, setTransform() {}, beginPath() {}, arc() {}, fill() {} };
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
	Object.assign(document, {
		elementFromPoint: () => (onScreen ? document.querySelector("p") : document.body),
	});
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	Reflect.deleteProperty(document, "elementFromPoint");
});

const sprays = () => document.querySelectorAll("[data-chat-particles]");

it("看得见的消息被删除时先碎成水珠，再换成删除后的样子，水珠散完画布自己清掉", () => {
	const { rerender } = render(<Row message={message} />);
	rerender(<Row message={deleted} />);
	expect(screen.getByText("晚安")).toBeTruthy();
	expect(sprays()).toHaveLength(1);
	// 动画期间消息列表重新拉取，不重来也不中断
	rerender(<Row message={{ ...deleted }} />);
	expect(sprays()).toHaveLength(1);
	act(() => vi.advanceTimersByTime(90));
	expect(screen.getByText("已删除")).toBeTruthy();
	act(() => vi.advanceTimersByTime(3000));
	expect(sprays()).toHaveLength(0);
});

it("不在屏幕上、减少动态效果或本来就是已删除时直接显示结果", () => {
	onScreen = false;
	const first = render(<Row message={message} />);
	first.rerender(<Row message={deleted} />);
	expect(screen.getByText("已删除")).toBeTruthy();
	first.unmount();

	onScreen = true;
	reduced = true;
	const second = render(<Row message={message} />);
	second.rerender(<Row message={deleted} />);
	expect(screen.getByText("已删除")).toBeTruthy();
	second.unmount();

	reduced = false;
	render(<Row message={deleted} />);
	expect(screen.getByText("已删除")).toBeTruthy();
	expect(sprays()).toHaveLength(0);
});

it("动画途中移出列表时不留计时器，水珠照样散完", () => {
	const { rerender, unmount } = render(<Row message={message} />);
	rerender(<Row message={deleted} />);
	unmount();
	act(() => vi.advanceTimersByTime(3000));
	expect(sprays()).toHaveLength(0);
	expect(vi.getTimerCount()).toBe(0);
});

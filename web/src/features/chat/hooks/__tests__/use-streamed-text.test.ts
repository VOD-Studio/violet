import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useStreamedText } from "../use-streamed-text";

interface Props {
	text: string;
	live: boolean;
	fromStart?: boolean;
}

const render = (initialProps: Props) =>
	renderHook(
		({ text, live, fromStart = false }: Props) => useStreamedText(text, live, fromStart),
		{
			initialProps,
		},
	);
const run = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("历史消息直接显示全文，编辑后也不动画", () => {
	const { result, rerender } = render({ text: "早先的回复", live: false });
	expect(result.current).toEqual({ text: "早先的回复", fade: [], writing: false });
	rerender({ text: "早先的回复改过了", live: false });
	expect(result.current.text).toBe("早先的回复改过了");
});

it("新增的部分逐步写出，写完后停下", () => {
	const draft = "一".repeat(20);
	const full = draft + "二".repeat(40);
	const { result, rerender } = render({ text: draft, live: true });
	expect(result.current.text).toBe(draft);
	rerender({ text: full, live: true });
	run(200);
	const partial = result.current.text.length;
	expect(partial).toBeGreaterThan(20);
	expect(partial).toBeLessThan(60);

	rerender({ text: full, live: false });
	expect(result.current.writing).toBe(true);
	run(3000);
	expect(result.current).toEqual({ text: full, fade: [], writing: false });
	rerender({ text: "改过了", live: false });
	expect(result.current.text).toBe("改过了");
});

it("刚写出的字越靠后越淡，停顿后续写不影响已经变实的字，最后全部变实", () => {
	const { result, rerender } = render({ text: "", live: true });
	rerender({ text: "一".repeat(30), live: true });
	run(300);
	const { fade } = result.current;
	expect(fade.length).toBeGreaterThan(5);
	expect(fade).toEqual([...fade].sort((a, b) => a - b));
	expect(fade[0]).toBeLessThan(0.2);
	expect(Math.max(...fade)).toBeLessThan(1);

	run(3000);
	expect(result.current.fade).toEqual([]);
	rerender({ text: `${"一".repeat(30)}${"二".repeat(10)}`, live: true });
	run(200);
	expect(result.current.fade.length).toBeGreaterThan(0);
	expect(result.current.fade.length).toBeLessThanOrEqual(result.current.text.length - 30);
	expect(result.current.fade[0]).toBeLessThan(0.3);

	rerender({ text: `${"一".repeat(30)}${"二".repeat(10)}`, live: false });
	run(3000);
	expect(result.current.fade).toEqual([]);
	expect(result.current.writing).toBe(false);
});

it("刚到达的整条短回复从头写出", () => {
	const { result } = render({ text: "在呢，怎么啦？", live: false, fromStart: true });
	expect(result.current).toEqual({ text: "", fade: [], writing: true });
	run(3000);
	expect(result.current).toEqual({ text: "在呢，怎么啦？", fade: [], writing: false });
});

it("表情、提及和网址不会露出一半", () => {
	const text = "看[笑:01890000-0000-7000-8000-000000000000]和@(mofu:1)https://a.example/b 😀好";
	const seen = new Set<string>();
	const { result } = render({ text, live: false, fromStart: true });
	for (let i = 0; i < 100; i++) {
		run(40);
		seen.add(result.current.text);
	}
	expect(seen.size).toBeGreaterThan(3);
	for (const partial of seen) {
		const rest = partial
			.replace("[笑:01890000-0000-7000-8000-000000000000]", "")
			.replace("@(mofu:1)", "")
			.replace("https://a.example/b", "");
		expect(rest).toMatch(/^看?和? ?(😀)?好?$/u);
	}
	expect(result.current.text).toBe(text);
});

it("加粗和行内代码写到一半时补上结尾", () => {
	const text = "先**浇透水**再看`虎尾兰`吧";
	const { result } = render({ text, live: false, fromStart: true });
	for (let i = 0; i < 100; i++) {
		run(40);
		const partial = result.current.text;
		expect(partial.split("**").length % 2, partial).toBe(1);
		expect(partial.split("`").length % 2, partial).toBe(1);
	}
	expect(result.current.text).toBe(text);
});

it("要求减少动态效果时直接显示全文", () => {
	vi.stubGlobal("matchMedia", () => ({
		matches: true,
		addEventListener() {},
		removeEventListener() {},
	}));
	const { result, rerender } = render({ text: "", live: true });
	rerender({ text: "一次给全", live: true });
	expect(result.current).toEqual({ text: "一次给全", fade: [], writing: false });
});

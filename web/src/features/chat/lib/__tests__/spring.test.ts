import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { springSet, springTo } from "../spring";

const options = { stiffness: 300, damping: 27 };
let reduced = false;

beforeEach(() => {
	reduced = false;
	vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
	vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
});
afterEach(() => {
	vi.runAllTimers();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("弹到目标后停下并通知一次", () => {
	const target = { x: 0, paint: vi.fn() };
	const onDone = vi.fn();
	springTo(target, "x", 100, { ...options, onDone });
	vi.advanceTimersByTime(100);
	expect(target.x).toBeGreaterThan(10);
	expect(target.x).toBeLessThan(100);
	vi.advanceTimersByTime(3000);
	expect(target.x).toBe(100);
	const painted = target.paint.mock.calls.length;
	vi.advanceTimersByTime(200);
	expect(target.paint).toHaveBeenCalledTimes(painted);
	expect(onDone).toHaveBeenCalledOnce();
});

it("中途换目标时接着当前的位置和速度走", () => {
	const target = { x: 0, paint: () => {} };
	springTo(target, "x", 100, options);
	vi.advanceTimersByTime(96);
	const turned = target.x;
	springTo(target, "x", 0, options);
	vi.advanceTimersByTime(16);
	expect(target.x).toBeGreaterThan(turned);
	vi.advanceTimersByTime(3000);
	expect(target.x).toBe(0);
});

it("直接取值会停下原来的弹簧", () => {
	const target = { x: 0, paint: () => {} };
	springTo(target, "x", 100, options);
	springSet(target, "x", 40);
	vi.advanceTimersByTime(500);
	expect(target.x).toBe(40);
});

it("减少动态效果时直接到位", () => {
	reduced = true;
	const target = { x: 0, paint: vi.fn() };
	const onDone = vi.fn();
	springTo(target, "x", 100, { ...options, onDone });
	expect(target.x).toBe(100);
	expect(target.paint).toHaveBeenCalledOnce();
	expect(onDone).toHaveBeenCalledOnce();
});

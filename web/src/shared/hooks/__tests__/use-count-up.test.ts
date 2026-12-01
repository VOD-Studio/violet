import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCountUp } from "../use-count-up";

describe("useCountUp", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it("首屏挂载时初始为 0 并在动画完成后达到目标值", () => {
		let now = 0;
		vi.spyOn(performance, "now").mockImplementation(() => now);
		const rafCallbacks: FrameRequestCallback[] = [];
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
			rafCallbacks.push(cb);
			return rafCallbacks.length;
		});

		const { result } = renderHook(() => useCountUp(100, 500));
		expect(result.current).toBe(0);

		// 推进一半时间
		now = 250;
		act(() => {
			const cb = rafCallbacks.shift();
			cb?.(now);
		});
		expect(result.current).toBeGreaterThan(0);
		expect(result.current).toBeLessThan(100);

		// 推进到完成
		now = 500;
		act(() => {
			const cb = rafCallbacks.shift();
			cb?.(now);
		});
		expect(result.current).toBe(100);
	});

	it("刷新读数时从已绘制的中间值继续，不退回旧起点", () => {
		let now = 0;
		let next: FrameRequestCallback | undefined;
		vi.spyOn(performance, "now").mockImplementation(() => now);
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
			next = callback;
			return 1;
		});
		const { result, rerender } = renderHook(({ value }) => useCountUp(value, 500), {
			initialProps: { value: 100 },
		});
		now = 250;
		act(() => next?.(now));
		const visible = result.current;
		rerender({ value: 200 });
		now += 16;
		act(() => next?.(now));
		expect(result.current).toBeGreaterThan(visible);
	});

	it("宿主要求减弱动态时直接显示目标，不调度动画帧", () => {
		document.documentElement.dataset.motion = "reduce";
		try {
			const frame = vi.spyOn(window, "requestAnimationFrame");
			const { result } = renderHook(() => useCountUp(87));
			expect(result.current).toBe(87);
			expect(frame).not.toHaveBeenCalled();
		} finally {
			delete document.documentElement.dataset.motion;
		}
	});

	it("目标值为 0 时直接返回 0", () => {
		const { result } = renderHook(() => useCountUp(0, 500));
		expect(result.current).toBe(0);
	});
});

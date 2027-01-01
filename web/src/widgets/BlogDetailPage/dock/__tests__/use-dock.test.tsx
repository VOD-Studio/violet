import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDock } from "../use-dock";

function scrollBy(step: number, times: number) {
	for (let index = 0; index < times; index++) {
		act(() => {
			Object.defineProperty(window, "scrollY", {
				configurable: true,
				value: window.scrollY + step,
			});
			window.dispatchEvent(new Event("scroll"));
			vi.advanceTimersByTime(20);
		});
	}
}

describe("useDock", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
	});
	afterEach(() => vi.useRealTimers());

	it("慢慢往下滚也会收起，慢慢往回滚再浮上来，来回晃动不算", () => {
		const dock = document.createElement("div");
		document.body.append(dock);
		renderHook(() => useDock({ current: dock }, { current: null }));

		scrollBy(8, 40);
		expect(dock.inert).toBe(true);

		scrollBy(-8, 3);
		scrollBy(8, 3);
		expect(dock.inert).toBe(true);

		scrollBy(-8, 7);
		expect(dock.inert).toBe(false);
		dock.remove();
	});
});

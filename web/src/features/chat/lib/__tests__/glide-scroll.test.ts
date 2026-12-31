import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { glideTo } from "../glide-scroll";

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
});
afterEach(() => {
	vi.useRealTimers();
});

function setup() {
	const area = document.createElement("div");
	const viewport = document.createElement("div");
	const thumb = document.createElement("div");
	area.append(viewport, thumb);
	Object.defineProperty(viewport, "scrollHeight", { value: 5000 });
	Object.defineProperty(viewport, "clientHeight", { value: 500 });
	const onEnd = vi.fn();
	glideTo(viewport, () => 4500, onEnd);
	return { viewport, thumb, onEnd };
}

it("再远也从最后一屏内滑起，停在目标上", () => {
	const { viewport, onEnd } = setup();
	expect(viewport.scrollTop).toBe(4050);
	vi.advanceTimersByTime(600);
	expect(viewport.scrollTop).toBe(4500);
	expect(onEnd).toHaveBeenCalledOnce();
});

it.each([
	["滚轮", "viewport", "wheel"],
	["按键", "viewport", "keydown"],
	["拖滑块", "thumb", "pointerdown"],
] as const)("途中%s就停下，不再改位置", (_, where, type) => {
	const view = setup();
	vi.advanceTimersByTime(100);
	view[where].dispatchEvent(new Event(type, { bubbles: true }));
	expect(view.onEnd).toHaveBeenCalledOnce();
	view.viewport.scrollTop = 1000;
	vi.advanceTimersByTime(600);
	expect(view.viewport.scrollTop).toBe(1000);
});

import { act, createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { animate } from "motion/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhotoStack, type PhotoStackImage } from "./photo-stack";

vi.mock("motion/react", async (importOriginal) => {
	const actual = await importOriginal<typeof import("motion/react")>();
	return { ...actual, animate: vi.fn(actual.animate) };
});

const images: PhotoStackImage[] = [
	{ src: "/one.jpg", alt: "第一张" },
	{ src: "/two.jpg", alt: "第二张" },
	{ src: "/three.jpg", alt: "第三张" },
	{ src: "/four.jpg", alt: "第四张" },
];
const sixImages: PhotoStackImage[] = [
	...images,
	{ src: "/five.jpg", alt: "第五张" },
	{ src: "/six.jpg", alt: "第六张" },
];
let restoreOffsetWidth: (() => void) | undefined;

afterEach(() => {
	restoreOffsetWidth?.();
	restoreOffsetWidth = undefined;
	vi.useRealTimers();
});

function stackProps(onImageOpen = vi.fn()) {
	return { images, onImageOpen, footer: <span>图集</span> };
}

function fireTimedPointerEvent(
	target: Element,
	type: "down" | "move" | "up",
	init: PointerEventInit,
	timeStamp: number,
) {
	const event =
		type === "down"
			? createEvent.pointerDown(target, init)
			: type === "move"
				? createEvent.pointerMove(target, init)
				: createEvent.pointerUp(target, init);
	Object.defineProperty(event, "timeStamp", { value: timeStamp });
	fireEvent(target, event);
}

function expectXReset(call: readonly unknown[] | undefined, expectedX: number) {
	if (!call) throw new Error("缺少回弹动画调用");
	const [value, target] = call;
	if (
		typeof value !== "object" ||
		value === null ||
		!("get" in value) ||
		typeof value.get !== "function"
	) {
		throw new TypeError("回弹动画首参不是 MotionValue");
	}
	const current = value.get();
	if (typeof current !== "number" || typeof target !== "number") {
		throw new TypeError("回弹动画位置不是数值");
	}
	expect(current).toBeCloseTo(expectedX);
	expect(target).toBe(0);
}

describe("PhotoStack", () => {
	it("默认急切加载顶图且允许调用方改为懒加载", () => {
		const { rerender } = render(<PhotoStack {...stackProps()} />);
		expect(screen.getByRole("img", { name: "第一张" }).getAttribute("loading")).toBe("eager");

		rerender(<PhotoStack {...stackProps()} loading="lazy" />);
		expect(screen.getByRole("img", { name: "第一张" }).getAttribute("loading")).toBe("lazy");
	});

	it("图片一直取不到时，点这张照片会再取一次", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		for (const delay of [1500, 5000, 15_000]) {
			fireEvent.error(screen.getByAltText("第一张"));
			act(() => vi.advanceTimersByTime(delay));
		}
		const failed = screen.getByAltText("第一张");
		fireEvent.error(failed);
		act(() => vi.advanceTimersByTime(60_000));
		expect(screen.getByAltText("第一张")).toBe(failed);

		fireEvent.pointerDown(screen.getByRole("button", { name: "第一张" }), {
			button: 0,
			clientX: 120,
			pointerId: 1,
		});
		expect(screen.getByAltText("第一张")).not.toBe(failed);
	});

	it("首张、中间、末张使用不同真实槽位状态", () => {
		vi.useFakeTimers();
		const { rerender } = render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");
		expect(stack.getAttribute("data-stack-state")).toBe("first");
		expect(stack.querySelectorAll('[data-card-state="right"]').length).toBe(3);
		expect(stack.querySelectorAll('[data-card-state="left"]').length).toBe(0);

		fireEvent.pointerDown(stack, { button: 0, clientX: 200, pointerId: 1 });
		fireEvent.pointerMove(stack, { clientX: -30, pointerId: 1 });
		fireEvent.pointerUp(stack, { clientX: -30, pointerId: 1 });
		act(() => vi.runAllTimers());
		expect(stack.getAttribute("data-stack-state")).toBe("middle");
		expect(stack.querySelectorAll('[data-card-state="left"]').length).toBe(1);
		expect(stack.querySelectorAll('[data-card-state="right"]').length).toBe(2);
		expect(
			[...stack.querySelectorAll<HTMLElement>("[data-card-depth]")].filter(
				(card) => Number(card.style.opacity) > 0.01,
			),
		).toHaveLength(3);
		fireEvent.pointerDown(stack, { button: 0, clientX: 100, pointerId: 9 });
		fireEvent.pointerMove(stack, { clientX: 180, pointerId: 9 });
		expect(stack.getAttribute("data-drag-direction")).toBe("left");
		const incomingPrevious = stack.querySelector(
			'[data-card-state="left"][data-card-depth="1"]',
		);
		const idleNext = stack.querySelector('[data-card-state="right"][data-card-depth="1"]');
		expect(Number(incomingPrevious?.getAttribute("data-card-z"))).toBeGreaterThan(
			Number(idleNext?.getAttribute("data-card-z")),
		);
		fireEvent.pointerCancel(stack, { pointerId: 9 });

		fireEvent.pointerDown(stack, { button: 0, clientX: 100, pointerId: 2 });
		fireEvent.pointerMove(stack, { clientX: -140, pointerId: 2 });
		fireEvent.pointerUp(stack, { clientX: -140, pointerId: 2 });
		act(() => vi.runAllTimers());
		fireEvent.pointerDown(stack, { button: 0, clientX: 100, pointerId: 3 });
		fireEvent.pointerMove(stack, { clientX: -140, pointerId: 3 });
		fireEvent.pointerUp(stack, { clientX: -140, pointerId: 3 });
		act(() => vi.runAllTimers());
		expect(stack.getAttribute("data-stack-state")).toBe("last");
		expect(stack.querySelectorAll('[data-card-state="left"]').length).toBe(3);
		expect(stack.querySelectorAll('[data-card-state="right"]').length).toBe(0);
		rerender(<PhotoStack {...stackProps()} />);
	});

	it("折叠态保留全部真实卡片并显示完整数量", () => {
		render(<PhotoStack {...stackProps()} images={sixImages} />);
		const stack = screen.getByRole("group");

		expect(stack.getAttribute("aria-label")).toBe("第 1 项，共 6 项");
		expect(screen.getByRole("button", { name: "展开全部照片，共 6 张" })).toBeTruthy();
		expect(stack.querySelectorAll('[data-card-state="current"]')).toHaveLength(1);
		expect(
			stack.querySelectorAll('[data-card-state="left"], [data-card-state="right"]'),
		).toHaveLength(5);
		const secondRear = stack.querySelector<HTMLElement>('[data-card-depth="2"]');
		const hiddenRear = stack.querySelector<HTMLElement>('[data-card-depth="3"]');
		expect(secondRear?.style.opacity).toBe("1");
		expect(hiddenRear?.style.opacity).toBe("0");
		expect(
			[...stack.querySelectorAll<HTMLElement>("[data-card-depth]")].filter(
				(card) => Number(card.style.opacity) > 0.01,
			),
		).toHaveLength(3);
	});

	it("正反向拖拽阶段同步换槽并交叉淡入淡出后卡", async () => {
		render(<PhotoStack {...stackProps()} images={sixImages} />);
		const stack = screen.getByRole("group");
		let hiddenRear = stack.querySelector<HTMLElement>('[data-card-depth="3"]');

		fireEvent.pointerDown(stack, { button: 0, clientX: 300, pointerId: 1 });
		fireEvent.pointerMove(stack, { clientX: 180, pointerId: 1 });
		expect(hiddenRear?.style.opacity).toBe("0");
		fireEvent.pointerUp(stack, { clientX: 180, pointerId: 1 });
		await waitFor(() => expect(stack.getAttribute("data-current-index")).toBe("1"));
		hiddenRear = screen.getByRole("button", { name: "第四张" });
		expect(hiddenRear?.style.opacity).toBe("0");
		const fadingPrevious = screen.getByRole("button", { name: "第一张" });
		const previousTransform = fadingPrevious.style.transform;

		fireEvent.pointerDown(stack, { button: 0, clientX: 300, pointerId: 2 });
		fireEvent.pointerMove(stack, { clientX: 180, pointerId: 2 });
		await waitFor(() => {
			expect(Number(hiddenRear?.style.opacity)).toBeGreaterThan(0);
			expect(Number(hiddenRear?.style.opacity)).toBeLessThan(1);
			expect(Number(fadingPrevious.style.opacity)).toBeGreaterThan(0);
			expect(Number(fadingPrevious.style.opacity)).toBeLessThan(1);
			expect(fadingPrevious.style.transform).not.toBe(previousTransform);
		});
		fireEvent.pointerUp(stack, { clientX: 180, pointerId: 2 });

		await waitFor(() => {
			expect(Number(hiddenRear?.style.opacity)).toBeGreaterThan(0.99);
			expect(Number(fadingPrevious.style.opacity)).toBeLessThan(0.01);
		});

		const returningTransform = fadingPrevious.style.transform;
		fireEvent.pointerDown(stack, { button: 0, clientX: 100, pointerId: 3 });
		fireEvent.pointerMove(stack, { clientX: 220, pointerId: 3 });
		await waitFor(() => {
			expect(Number(fadingPrevious.style.opacity)).toBeGreaterThan(0);
			expect(Number(fadingPrevious.style.opacity)).toBeLessThan(1);
			expect(Number(hiddenRear?.style.opacity)).toBeGreaterThan(0);
			expect(Number(hiddenRear?.style.opacity)).toBeLessThan(1);
			expect(fadingPrevious.style.transform).not.toBe(returningTransform);
		});
		fireEvent.pointerUp(stack, { clientX: 220, pointerId: 3 });

		await waitFor(() => {
			expect(stack.getAttribute("data-current-index")).toBe("1");
			expect(Number(fadingPrevious.style.opacity)).toBeGreaterThan(0.99);
			expect(Number(hiddenRear?.style.opacity)).toBeLessThan(0.01);
		});
	});

	it("首尾不循环，边界拖动回弹且未误触打开", () => {
		vi.useFakeTimers();
		const onImageOpen = vi.fn();
		render(<PhotoStack {...stackProps(onImageOpen)} />);
		const stack = screen.getByRole("group");
		fireEvent.pointerDown(stack, { button: 0, clientX: 100, pointerId: 1 });
		fireEvent.pointerMove(stack, { clientX: 190, pointerId: 1 });
		fireEvent.pointerUp(stack, { clientX: 190, pointerId: 1 });
		expect(stack.getAttribute("data-current-index")).toBe("0");
		fireEvent.click(screen.getByRole("button", { name: "第一张" }));
		expect(onImageOpen.mock.calls.length).toBe(0);
		vi.runAllTimers();

		fireEvent.keyDown(stack, { key: "ArrowLeft" });
		expect(stack.getAttribute("data-current-index")).toBe("0");
	});

	it("短距离快速轻扫也会按释放速度切换照片", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");

		fireTimedPointerEvent(stack, "down", { button: 0, clientX: 200, pointerId: 1 }, 100);
		fireTimedPointerEvent(stack, "move", { clientX: 170, pointerId: 1 }, 300);
		fireTimedPointerEvent(stack, "move", { clientX: 140, pointerId: 1 }, 360);
		fireTimedPointerEvent(stack, "up", { clientX: 140, pointerId: 1 }, 430);
		act(() => vi.advanceTimersByTime(220));

		expect(stack.getAttribute("data-current-index")).toBe("1");
	});

	it("中等距离慢拖松手后也会提交切换", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");

		fireTimedPointerEvent(stack, "down", { button: 0, clientX: 200, pointerId: 1 }, 100);
		fireTimedPointerEvent(stack, "move", { clientX: 130, pointerId: 1 }, 400);
		fireTimedPointerEvent(stack, "up", { clientX: 130, pointerId: 1 }, 500);
		act(() => vi.advanceTimersByTime(220));

		expect(stack.getAttribute("data-current-index")).toBe("1");
	});

	it("视觉阈值前释放按当前位置小幅续冲后进入后置槽", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");

		fireTimedPointerEvent(stack, "down", { button: 0, clientX: 200, pointerId: 1 }, 100);
		fireTimedPointerEvent(stack, "move", { clientX: 110, pointerId: 1 }, 400);
		vi.mocked(animate).mockClear();
		fireTimedPointerEvent(stack, "up", { clientX: 110, pointerId: 1 }, 500);

		const [value, target] = vi.mocked(animate).mock.calls[0] ?? [];
		if (
			typeof value !== "object" ||
			value === null ||
			!("get" in value) ||
			typeof value.get !== "function"
		) {
			throw new TypeError("缺少旧顶卡横向插槽动画");
		}
		expect(value.get()).toBeCloseTo(-90);
		expect(target).toEqual([null, expect.closeTo(-145.6, 5), expect.closeTo(-29.71696, 5)]);
		const transition = vi.mocked(animate).mock.calls[0]?.[2];
		expect(transition).toMatchObject({
			duration: 0.22,
			times: [0, expect.closeTo(56 / 220, 5), 1],
		});
	});

	it("轻扫续冲到峰值时迅速切换卡片层级", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");
		const current = screen.getByRole("button", { name: "第一张" });
		const incoming = screen.getByRole("button", { name: "第二张" });

		fireTimedPointerEvent(stack, "down", { button: 0, clientX: 200, pointerId: 1 }, 100);
		fireTimedPointerEvent(stack, "move", { clientX: 110, pointerId: 1 }, 400);
		fireTimedPointerEvent(stack, "up", { clientX: 110, pointerId: 1 }, 500);
		expect(Number(current.getAttribute("data-card-z"))).toBe(100);
		expect(Number(incoming.getAttribute("data-card-z"))).toBe(69);

		act(() => vi.advanceTimersByTime(55));
		expect(Number(current.getAttribute("data-card-z"))).toBe(100);
		act(() => vi.advanceTimersByTime(1));
		expect(stack.getAttribute("data-current-index")).toBe("1");
		expect(screen.getByRole("button", { name: "第一张" }).getAttribute("data-card-state")).toBe(
			"left",
		);
		expect(screen.getByRole("button", { name: "第二张" }).getAttribute("data-card-state")).toBe(
			"current",
		);

		act(() => vi.advanceTimersByTime(164));
		expect(stack.getAttribute("data-current-index")).toBe("1");
	});

	it("拖过视觉阈值后释放仍直接插入后置槽", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");
		const current = screen.getByRole("button", { name: "第一张" });
		const incoming = screen.getByRole("button", { name: "第二张" });

		fireTimedPointerEvent(stack, "down", { button: 0, clientX: 300, pointerId: 1 }, 100);
		fireTimedPointerEvent(stack, "move", { clientX: 20, pointerId: 1 }, 300);
		expect(Number(current.getAttribute("data-card-z"))).toBe(90);
		expect(Number(incoming.getAttribute("data-card-z"))).toBe(100);

		vi.mocked(animate).mockClear();
		fireTimedPointerEvent(stack, "up", { clientX: 20, pointerId: 1 }, 350);
		const target = vi.mocked(animate).mock.calls[0]?.[1];
		if (typeof target !== "number") throw new TypeError("旧顶卡未直接插入后置槽");
		expect(target).toBeCloseTo(-29.71696, 5);
	});

	it("恰好在视觉峰值释放时直接插槽并立即切换层级", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");
		const current = screen.getByRole("button", { name: "第一张" });
		const incoming = screen.getByRole("button", { name: "第二张" });

		fireTimedPointerEvent(stack, "down", { button: 0, clientX: 300, pointerId: 1 }, 100);
		fireTimedPointerEvent(stack, "move", { clientX: 80, pointerId: 1 }, 300);
		expect(Number(current.getAttribute("data-card-z"))).toBe(100);
		expect(Number(incoming.getAttribute("data-card-z"))).toBe(69);

		vi.mocked(animate).mockClear();
		fireTimedPointerEvent(stack, "up", { clientX: 76, pointerId: 1 }, 350);
		expect(stack.getAttribute("data-current-index")).toBe("1");
		expect(screen.getByRole("button", { name: "第一张" }).getAttribute("data-card-state")).toBe(
			"left",
		);
		expect(screen.getByRole("button", { name: "第二张" }).getAttribute("data-card-state")).toBe(
			"current",
		);
		const target = vi.mocked(animate).mock.calls[0]?.[1];
		if (typeof target !== "number") throw new TypeError("峰值释放重复补拉");
		expect(target).toBeCloseTo(-29.71696, 5);

		act(() => vi.advanceTimersByTime(220));
		expect(stack.getAttribute("data-current-index")).toBe("1");
	});

	it("拖过视觉阈值后反向收回至释放阈值内会回弹", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");

		fireTimedPointerEvent(stack, "down", { button: 0, clientX: 300, pointerId: 1 }, 100);
		fireTimedPointerEvent(stack, "move", { clientX: 20, pointerId: 1 }, 300);
		expect(stack.getAttribute("data-current-index")).toBe("0");
		// 释放阈值 = min(width * 0.16, 80) = 44.8，-40 在阈值内且与回拖速度方向相反，不构成轻扫。
		fireTimedPointerEvent(stack, "up", { clientX: 260, pointerId: 1 }, 350);
		act(() => vi.runAllTimers());

		expect(stack.getAttribute("data-current-index")).toBe("0");
		expect(Number(stack.getAttribute("data-current-offset"))).toBe(0);
	});

	it("首尾越界拖动保留阻尼轨迹并在松手后回弹", () => {
		vi.useFakeTimers();
		const offsetWidthSpy = vi
			.spyOn(HTMLElement.prototype, "offsetWidth", "get")
			.mockReturnValue(280);
		restoreOffsetWidth = () => offsetWidthSpy.mockRestore();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");
		act(() => vi.advanceTimersByTime(500));
		const setPointerCapture = vi.fn();
		const hasPointerCapture = vi.fn(() => true);
		const releasePointerCapture = vi.fn();
		Object.assign(stack, { setPointerCapture, hasPointerCapture, releasePointerCapture });

		fireEvent.pointerDown(stack, { button: 0, clientX: 100, pointerId: 1 });
		expect(setPointerCapture).toHaveBeenCalledWith(1);
		fireEvent.pointerMove(stack, { clientX: 360, pointerId: 1 });
		const firstBoundaryOffset = Number(stack.getAttribute("data-current-offset"));
		expect(firstBoundaryOffset).toBeGreaterThan(0);
		expect(firstBoundaryOffset).toBeLessThan(260);
		vi.mocked(animate).mockClear();
		fireEvent.pointerUp(stack, { clientX: 360, pointerId: 1 });
		const boundaryCalls = vi.mocked(animate).mock.calls;
		expectXReset(boundaryCalls[0], firstBoundaryOffset);
		const boundarySpring = { type: "spring", stiffness: 320, damping: 36 };
		expect(boundaryCalls[0]?.[2]).toMatchObject(boundarySpring);
		const followerCall = boundaryCalls.find(
			(call) => typeof call[1] === "number" && Math.abs(call[1] - 29.71696) < 0.001,
		);
		expect(followerCall?.[2]).toMatchObject(boundarySpring);
		const followerValue = followerCall?.[0];
		if (
			typeof followerValue !== "object" ||
			followerValue === null ||
			!("get" in followerValue) ||
			typeof followerValue.get !== "function"
		) {
			throw new TypeError("边界后卡未同步回弹");
		}
		expect(followerValue.get()).not.toBeCloseTo(29.71696);
		expect(hasPointerCapture).toHaveBeenCalledWith(1);
		expect(releasePointerCapture).toHaveBeenCalledWith(1);
		act(() => vi.runAllTimers());
		expect(stack.getAttribute("data-current-index")).toBe("0");
		expect(stack.querySelectorAll('[data-card-state="right"]')).toHaveLength(3);
		expect(Number(stack.getAttribute("data-current-offset"))).toBe(0);

		for (let pointerId = 2; pointerId <= 4; pointerId += 1) {
			fireEvent.pointerDown(stack, { button: 0, clientX: 200, pointerId });
			fireEvent.pointerMove(stack, { clientX: -140, pointerId });
			fireEvent.pointerUp(stack, { clientX: -140, pointerId });
			act(() => vi.runAllTimers());
		}
		expect(stack.getAttribute("data-current-index")).toBe("3");

		setPointerCapture.mockClear();
		hasPointerCapture.mockClear();
		releasePointerCapture.mockClear();
		fireEvent.pointerDown(stack, { button: 0, clientX: 100, pointerId: 5 });
		expect(setPointerCapture).toHaveBeenCalledWith(5);
		fireEvent.pointerMove(stack, { clientX: 10, pointerId: 5 });
		const lastBoundaryOffset = Number(stack.getAttribute("data-current-offset"));
		expect(lastBoundaryOffset).toBeLessThan(0);
		expect(lastBoundaryOffset).toBeGreaterThan(-90);
		vi.mocked(animate).mockClear();
		fireEvent.pointerUp(stack, { clientX: 10, pointerId: 5 });
		expectXReset(vi.mocked(animate).mock.calls[0], lastBoundaryOffset);
		expect(hasPointerCapture).toHaveBeenCalledWith(5);
		expect(releasePointerCapture).toHaveBeenCalledWith(5);
		act(() => vi.runAllTimers());
		expect(stack.getAttribute("data-current-index")).toBe("3");
		expect(Number(stack.getAttribute("data-current-offset"))).toBe(0);
	});

	it("拖过阈值后旧卡平滑插入后置槽位并提交索引", () => {
		vi.useFakeTimers();
		const onImageOpen = vi.fn();
		render(<PhotoStack {...stackProps(onImageOpen)} />);
		const stack = screen.getByRole("group");
		const incoming = screen.getByRole("button", { name: "第二张" });
		fireEvent.pointerDown(stack, { button: 0, clientX: 200, pointerId: 1 });
		fireEvent.pointerMove(stack, { clientX: -30, pointerId: 1 });
		expect(incoming.getAttribute("data-card-state")).toBe("right");
		fireEvent.pointerUp(stack, { clientX: -30, pointerId: 1 });
		expect(stack.getAttribute("data-current-index")).toBe("1");
		act(() => vi.advanceTimersByTime(220));
		expect(stack.getAttribute("data-current-index")).toBe("1");
		expect(screen.getByRole("button", { name: "第二张" }).getAttribute("data-card-state")).toBe(
			"current",
		);

		fireEvent.click(screen.getByRole("button", { name: /展开全部照片，共 4 张/ }));
		expect(screen.getByRole("button", { name: "收起为堆叠" })).toBeTruthy();
		const gridThird = screen.getByRole("button", { name: "查看第 3 张图片" });
		fireEvent.click(gridThird);
		expect(onImageOpen.mock.calls).toEqual([[2, gridThird]]);
		// 展开态点击图片仅上报索引，是否收起由调用方决定，保持展开。
		expect(screen.getByRole("button", { name: "收起为堆叠" })).toBeTruthy();
	});

	it("翻页、展开和收起都沿用同一批图片节点", async () => {
		render(<PhotoStack {...stackProps()} align="start" />);
		const nodes = () => images.map(({ alt }) => screen.getByRole("img", { name: alt }));
		const before = nodes();
		const expectSameNodes = () => {
			nodes().forEach((node, index) => {
				expect(node, `第 ${index + 1} 张被重建`).toBe(before[index]);
			});
		};
		const stack = screen.getByRole("group");

		fireEvent.keyDown(stack, { key: "ArrowRight" });
		await waitFor(() => expect(stack.getAttribute("data-current-index")).toBe("1"));
		expectSameNodes();

		fireEvent.click(screen.getByRole("button", { name: /展开全部照片/ }));
		expect(screen.queryByRole("button", { name: "下一张" })).toBeNull();
		fireEvent.keyDown(stack, { key: "ArrowRight" });
		expect(stack.getAttribute("data-current-index"), "铺开后方向键不翻页").toBe("1");
		expectSameNodes();

		// 途中就可以折返，不必等动画结束。
		fireEvent.click(screen.getByRole("button", { name: "收起为堆叠" }));
		expectSameNodes();
		fireEvent.click(screen.getByRole("button", { name: /展开全部照片/ }));
		await waitFor(() => {
			for (const button of screen.getAllByRole("button", { name: /查看第 \d 张图片/ })) {
				expect(button.style.opacity, "堆叠里藏着的卡片铺开后也要看得见").toBe("1");
			}
		});
		fireEvent.click(screen.getByRole("button", { name: "查看第 3 张图片" }));
		fireEvent.click(screen.getByRole("button", { name: "收起为堆叠" }));
		expect(
			screen.getByRole("button", { name: "第三张" }).getAttribute("data-card-state"),
			"收起后停在刚看过的那张",
		).toBe("current");
		expectSameNodes();
		await waitFor(() => {
			for (const image of nodes()) {
				expect(image.parentElement?.style.width).toBe("100%");
				expect(image.parentElement?.style.transform).toBe("none");
			}
		});
	});

	it("拖远后往回收、松手时仍在释放阈值外，也按反悔处理", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");

		fireTimedPointerEvent(stack, "down", { button: 0, clientX: 300, pointerId: 1 }, 100);
		fireTimedPointerEvent(stack, "move", { clientX: 140, pointerId: 1 }, 300);
		fireTimedPointerEvent(stack, "move", { clientX: 220, pointerId: 1 }, 600);
		// 停住再松手：位移 -80 超过释放阈值 44.8，但已从 -160 退回一半。
		fireTimedPointerEvent(stack, "up", { clientX: 220, pointerId: 1 }, 900);
		act(() => vi.runAllTimers());

		expect(stack.getAttribute("data-current-index")).toBe("0");
		expect(Number(stack.getAttribute("data-current-offset"))).toBe(0);
	});

	it("上一张尚未落位时按下，先提交再接管这次拖拽", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");

		for (const [pointerId, start] of [
			[1, 100],
			[2, 180],
		] as const) {
			fireTimedPointerEvent(stack, "down", { button: 0, clientX: 300, pointerId }, start);
			fireTimedPointerEvent(stack, "move", { clientX: 200, pointerId }, start + 40);
			fireTimedPointerEvent(stack, "up", { clientX: 200, pointerId }, start + 60);
		}
		act(() => vi.runAllTimers());

		expect(stack.getAttribute("data-current-index")).toBe("2");
	});

	it("前一张仍在回槽时新顶卡即可接管下一次拖拽", () => {
		vi.useFakeTimers();
		const offsetWidthSpy = vi
			.spyOn(HTMLElement.prototype, "offsetWidth", "get")
			.mockReturnValue(280);
		restoreOffsetWidth = () => offsetWidthSpy.mockRestore();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");
		act(() => vi.advanceTimersByTime(500));
		vi.mocked(animate).mockClear();

		fireTimedPointerEvent(stack, "down", { button: 0, clientX: 200, pointerId: 1 }, 100);
		fireTimedPointerEvent(stack, "move", { clientX: 110, pointerId: 1 }, 140);
		fireTimedPointerEvent(stack, "up", { clientX: 110, pointerId: 1 }, 160);
		const incomingXAnimation = vi.mocked(animate).mock.calls.find(([value, target]) => {
			if (
				target !== 0 ||
				typeof value !== "object" ||
				value === null ||
				!("get" in value) ||
				typeof value.get !== "function"
			)
				return false;
			return true;
		});
		const rearXAnimation = vi.mocked(animate).mock.calls.find(([value, target]) => {
			if (
				typeof target !== "number" ||
				Math.abs(target - 29.71696) > 0.001 ||
				typeof value !== "object" ||
				value === null ||
				!("get" in value) ||
				typeof value.get !== "function"
			)
				return false;
			return true;
		});
		const incomingX = incomingXAnimation?.[0];
		const rearX = rearXAnimation?.[0];
		if (
			typeof incomingX !== "object" ||
			incomingX === null ||
			!("get" in incomingX) ||
			typeof incomingX.get !== "function" ||
			!("set" in incomingX) ||
			typeof incomingX.set !== "function"
		)
			throw new TypeError("缺少新顶卡横向回中动画");
		if (
			typeof rearX !== "object" ||
			rearX === null ||
			!("get" in rearX) ||
			typeof rearX.get !== "function" ||
			!("set" in rearX) ||
			typeof rearX.set !== "function"
		)
			throw new TypeError("缺少后置卡换位动画");
		act(() => vi.advanceTimersByTime(56));
		expect(stack.getAttribute("data-current-index")).toBe("1");
		incomingX.set(18);
		rearX.set(45);

		fireTimedPointerEvent(stack, "down", { button: 0, clientX: 200, pointerId: 2 }, 260);
		const dragOrigin = incomingX.get();
		const rearOrigin = rearX.get();
		fireTimedPointerEvent(stack, "move", { clientX: 199, pointerId: 2 }, 290);
		expect(incomingX.get()).toBeCloseTo(dragOrigin - 1);
		expect(rearX.get()).toBeCloseTo(rearOrigin + (0 - rearOrigin) * (1 / 224));
		expect(Number(stack.getAttribute("data-current-offset"))).toBeCloseTo(dragOrigin - 1);
		expect(screen.getByRole("button", { name: "第二张" }).getAttribute("data-card-state")).toBe(
			"current",
		);
	});

	it("拉出至只剩 1/5 前 1:1 跟手置顶，过阈值后目标卡置顶且当前卡继续同向移动", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");
		const current = screen.getByRole("button", { name: "第一张" });
		const incoming = screen.getByRole("button", { name: "第二张" });

		fireEvent.pointerDown(stack, { button: 0, clientX: 300, pointerId: 1 });

		// 1. 中大行程拉出 (120px < 280*0.8=224px) -> 1:1 跟手，当前卡在顶层 (100)，后卡在底层 (69)
		fireEvent.pointerMove(stack, { clientX: 180, pointerId: 1 });
		expect(Number(current.getAttribute("data-card-z"))).toBe(100);
		expect(Number(incoming.getAttribute("data-card-z"))).toBe(69);
		expect(Number(stack.getAttribute("data-current-offset"))).toBe(-120);

		// 2. 超出 4/5 阈值继续向左拉 (280px > 224px) -> 目标卡置顶 (100)，当前卡钻入底层 (90) 并继续向左
		fireEvent.pointerMove(stack, { clientX: 20, pointerId: 1 });
		expect(Number(current.getAttribute("data-card-z"))).toBe(90);
		expect(Number(incoming.getAttribute("data-card-z"))).toBe(100);
		expect(Number(stack.getAttribute("data-current-offset"))).toBeCloseTo(-243.6, 1);

		// 3. 再往外拖仍不逆向回插，松手后才进入后置槽位
		fireEvent.pointerMove(stack, { clientX: -36, pointerId: 1 });
		expect(Number(stack.getAttribute("data-current-offset"))).toBeCloseTo(-263.2, 1);
		fireEvent.pointerUp(stack, { clientX: -36, pointerId: 1 });
		act(() => vi.advanceTimersByTime(220));
		expect(stack.getAttribute("data-current-index")).toBe("1");
	});

	it("支持点击顶图经 pointer 事件打开预览、点击露边后卡与箭头切页及水平滚轮切页", () => {
		vi.useFakeTimers();
		const onImageOpen = vi.fn();
		render(<PhotoStack {...stackProps(onImageOpen)} expandable={false} footer={undefined} />);
		const stack = screen.getByRole("group");
		expect(screen.queryByRole("button", { name: /展开全部照片/ })).toBeNull();

		// 真实浏览器中 setPointerCapture 会把 click 重定向到舞台，但 pointerDown→pointerUp 轻点顶图应打开预览
		const firstButton = screen.getByRole("button", { name: "第一张" });
		fireEvent.pointerDown(firstButton, { button: 0, clientX: 120, pointerId: 11 });
		fireEvent.pointerUp(stack, { clientX: 122, pointerId: 11 });
		fireEvent.click(firstButton);
		expect(onImageOpen).toHaveBeenCalledTimes(1);
		expect(onImageOpen).toHaveBeenCalledWith(0, firstButton);

		// 点击右侧露出的相邻后卡应切到下一张
		act(() => vi.advanceTimersByTime(400));
		const secondButton = screen.getByRole("button", { name: "第二张" });
		fireEvent.pointerDown(secondButton, { button: 0, clientX: 200, pointerId: 12 });
		fireEvent.pointerUp(stack, { clientX: 200, pointerId: 12 });
		act(() => vi.advanceTimersByTime(260));
		expect(stack.getAttribute("data-current-index")).toBe("1");

		// 点击翻页箭头按钮切到第三张再切回第二张
		fireEvent.click(screen.getByRole("button", { name: "下一张" }));
		act(() => vi.advanceTimersByTime(260));
		expect(stack.getAttribute("data-current-index")).toBe("2");

		fireEvent.click(screen.getByRole("button", { name: "上一张" }));
		act(() => vi.advanceTimersByTime(260));
		expect(stack.getAttribute("data-current-index")).toBe("1");

		// 触控板水平滑动翻页
		act(() => vi.advanceTimersByTime(400));
		fireEvent.wheel(stack, { deltaX: 60, deltaY: 2 });
		act(() => vi.advanceTimersByTime(260));
		expect(stack.getAttribute("data-current-index")).toBe("2");
	});

	it("一次横向滚动只翻一张，惯性里再发力才翻下一张", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");
		const swipe = (...distances: number[]) => {
			for (const deltaX of distances) {
				fireEvent.wheel(stack, { deltaX, deltaY: 0 });
				act(() => vi.advanceTimersByTime(16));
			}
			act(() => vi.advanceTimersByTime(80));
		};
		expect(fireEvent.wheel(stack, { deltaX: 2, deltaY: 0 }), "不触发浏览器后退").toBe(false);
		swipe(30, 60, 50, 40, 30, 20, 10);
		expect(stack.getAttribute("data-current-index")).toBe("1");
		swipe(8, 40, 60, 50);
		expect(stack.getAttribute("data-current-index")).toBe("2");
	});

	it("从箭头上起手也能滑，刚松手就再滑不会丢", () => {
		vi.useFakeTimers();
		render(<PhotoStack {...stackProps()} />);
		const stack = screen.getByRole("group");
		const flick = (from: Element) => {
			fireEvent.pointerDown(from, { button: 0, clientX: 240, pointerId: 1 });
			fireEvent.pointerMove(stack, { clientX: 120, pointerId: 1 });
			fireEvent.pointerUp(stack, { clientX: 120, pointerId: 1 });
		};
		flick(screen.getByRole("button", { name: "下一张" }));
		flick(stack);
		act(() => vi.advanceTimersByTime(260));
		expect(stack.getAttribute("data-current-index")).toBe("2");
		const back = screen.getByRole("button", { name: "上一张" });
		fireEvent.pointerDown(back, { button: 0, clientX: 20, pointerId: 1 });
		fireEvent.pointerUp(stack, { clientX: 20, pointerId: 1 });
		fireEvent.click(back, { detail: 1 });
		act(() => vi.advanceTimersByTime(260));
		expect(stack.getAttribute("data-current-index"), "点一次箭头只翻一张").toBe("1");
	});
});

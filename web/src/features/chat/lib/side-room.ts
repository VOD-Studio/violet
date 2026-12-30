import { springSet, springStop, springTo } from "@shared/lib/spring";

/** 侧栏的宽度，像素。 */
export const SIDE_WIDTH = 336;

/** 给侧栏让位：宽度一次换好，再把看得见的东西从原处滑过去。 */
export interface SideRoom {
	/** 右边让出多少，写进 `--chat-side`。 */
	give: (width: number) => void;
	dispose: () => void;
}

/** @param host - 对话区，`--chat-side` 写在它上面 */
export function createSideRoom(host: HTMLElement): SideRoom {
	let side = 0;
	let gap = 0;
	let movers: { element: HTMLElement; distance: number }[] = [];
	const slide = {
		x: 0,
		paint() {
			const edge = gap * slide.x;
			for (const { element, distance } of movers) {
				const shift = distance * slide.x;
				element.style.translate = Math.abs(shift) > 0.05 ? `${shift.toFixed(2)}px` : "";
			}
			// 输入栏和标题只有一行，逐帧改宽度不碰消息
			const right = Math.abs(edge) > 0.05 ? `${(side + edge).toFixed(2)}px` : "";
			for (const composer of host.querySelectorAll<HTMLElement>("[data-chat-composer]")) {
				composer.style.right = right;
			}
			for (const header of host.querySelectorAll<HTMLElement>("[data-chat-panel] > header")) {
				header.style.marginRight = right;
			}
		},
	};
	const visible = () => {
		const list = host.querySelector<HTMLElement>("[data-chat-timeline]");
		const frame = host.getBoundingClientRect();
		const items = [
			...(list?.children ?? []),
			...host.querySelectorAll<HTMLElement>("[data-chat-float]"),
		] as HTMLElement[];
		return items.flatMap((element) => {
			const box = element.getBoundingClientRect();
			return box.bottom > frame.top && box.top < frame.bottom ? [{ element, box }] : [];
		});
	};
	return {
		give(width) {
			if (width === side) return;
			const before = visible();
			const shown = side + gap * slide.x;
			springSet(slide, "x", 0);
			slide.paint();
			side = width;
			gap = shown - width;
			host.style.setProperty("--chat-side", `${width}px`);
			movers = before.map(({ element, box }) => {
				const next = element.getBoundingClientRect();
				const toRight =
					element.dataset.chatGroup === "mine" || "chatFloat" in element.dataset;
				const toLeft = element.dataset.chatGroup === "theirs";
				return {
					element,
					distance: toRight
						? box.right - next.right
						: toLeft
							? box.left - next.left
							: (box.left + box.right - next.left - next.right) / 2,
				};
			});
			springSet(slide, "x", 1);
			slide.paint();
			springTo(slide, "x", 0, { stiffness: 260, damping: 30 });
		},
		dispose() {
			springStop(slide);
			slide.x = 0;
			slide.paint();
		},
	};
}

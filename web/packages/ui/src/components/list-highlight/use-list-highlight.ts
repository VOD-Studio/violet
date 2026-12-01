"use client";

import { type RefCallback, useCallback, useRef } from "react";

const ITEM = "[data-list-highlight-item]";
const OWNER = "[data-list-highlight]";
const DISABLED = ":disabled, [aria-disabled='true'], [data-disabled]";
const ACTIVE_TARGET = `${ITEM}[data-list-highlight-active="true"], ${ITEM}[data-state="open"]`;
const PERSISTENT_SELECTION = "data-list-highlight-selected";
const SELECTION_ANCHOR = "data-list-highlight-selection-anchor";

/** `pointer` 跟随悬停或键盘焦点，`focus` 跟随菜单的真实焦点，`active` 只读宿主标记的当前项。 */
export type ListHighlightMode = "pointer" | "focus" | "active";

/** 是否应显示键盘焦点反馈；环境不支持 `:focus-visible` 时保留反馈。 */
export function isKeyboardFocus(element: Element) {
	try {
		return element.matches(":focus-visible");
	} catch {
		return true;
	}
}

/** 指定谁驱动滑块，以及离开列表的判定由谁负责。 */
interface HighlightOptions {
	/** @default `"pointer"` */
	mode?: ListHighlightMode;
	/** Dropdown 的安全区统一判断真正离开，由 clearPointer 清除悬停目标。 */
	manualPointerLeave?: boolean;
}

/** 仅命中本列表的条目；嵌套列表的事件会冒泡，但不能移动外层滑块。 */
function ownItem(root: HTMLElement, target: EventTarget | null) {
	const item = target instanceof Element ? target.closest<HTMLElement>(ITEM) : null;
	return item?.closest(OWNER) === root ? item : null;
}

function enabled(root: HTMLElement, item: HTMLElement | null): item is HTMLElement {
	return item !== null && item.closest(OWNER) === root && !item.matches(DISABLED);
}

function fallbackActiveItem(root: HTMLElement) {
	for (const item of root.querySelectorAll<HTMLElement>(ACTIVE_TARGET)) {
		if (enabled(root, item)) return item;
	}
	return null;
}

/** 多选不合并为单块；收起目录中的叶项也不能与它的可见标题争夺底色。 */
function singleVisibleSelection(root: HTMLElement) {
	let selected: HTMLElement | null = null;
	for (const item of root.querySelectorAll<HTMLElement>(`${ITEM}[${PERSISTENT_SELECTION}]`)) {
		if (!enabled(root, item) || !(item.checkVisibility?.() ?? item.getClientRects().length))
			continue;
		if (selected) return null;
		selected = item;
	}
	return selected;
}

function focusTarget(root: HTMLElement, target: EventTarget | null, mode: ListHighlightMode) {
	if (mode === "active") return null;
	const item = ownItem(root, target);
	return item && !item.matches(DISABLED) && (mode === "focus" || isKeyboardFocus(item))
		? item
		: null;
}

function measureLayer(
	root: HTMLElement,
	item: HTMLElement,
	prefix: "--v-list-hl" | "--v-list-selection",
	nativeAnchor: boolean,
) {
	root.style.setProperty(`${prefix}-radius`, getComputedStyle(item).borderRadius);
	if (nativeAnchor) return;
	const rect = item.getBoundingClientRect();
	const origin = root.getBoundingClientRect();
	// 包围盒包含祖先的缩放，底色的位移和尺寸仍使用容器自己的 CSS 像素。
	const scaleX = (root.offsetWidth && origin.width / root.offsetWidth) || 1;
	const scaleY = (root.offsetHeight && origin.height / root.offsetHeight) || 1;
	const x = (rect.left - origin.left) / scaleX - root.clientLeft + root.scrollLeft;
	const y = (rect.top - origin.top) / scaleY - root.clientTop + root.scrollTop;
	root.style.setProperty(`${prefix}-x`, `${x}px`);
	root.style.setProperty(`${prefix}-y`, `${y}px`);
	root.style.setProperty(`${prefix}-width`, `${rect.width / scaleX}px`);
	root.style.setProperty(`${prefix}-height`, `${rect.height / scaleY}px`);
}

/**
 * 在一个列表根节点上绑定滑块；拥有该节点的指针、焦点、观察器和待执行的清理帧。
 *
 * @param manualPointerLeave - 设为 `true` 时，跨面板的指针安全区由调用方判定。
 * @returns `clearPointer` 结束悬停；`detach` 解除绑定，并清除留在根节点上的几何样式。
 */
function attachListHighlight(
	root: HTMLElement,
	mode: ListHighlightMode,
	manualPointerLeave: boolean,
) {
	root.setAttribute("data-list-highlight", "");
	const nativeAnchor = globalThis.CSS?.supports?.("anchor-scope", "--v-list-row");
	let anchor: HTMLElement | null = null;
	let selection: HTMLElement | null = null;
	let hovered: HTMLElement | null = null;
	let focused = focusTarget(root, root.ownerDocument.activeElement, mode);
	let active: HTMLElement | null = null;
	let visible = false;
	let focusInside = root.contains(root.ownerDocument.activeElement);
	let pointerZone: "outside" | "inside" | "disabled" = "outside";
	let clearFrame = 0;
	const cancelClear = () => {
		if (clearFrame) cancelAnimationFrame(clearFrame);
		clearFrame = 0;
	};
	const measureActive = () => {
		if (active) measureLayer(root, active, "--v-list-hl", nativeAnchor);
	};
	const measureSelection = () => {
		if (selection) measureLayer(root, selection, "--v-list-selection", nativeAnchor);
	};
	const resize =
		typeof ResizeObserver === "undefined"
			? null
			: new ResizeObserver(() => {
					measureActive();
					measureSelection();
				});
	const syncSelection = () => {
		const next = singleVisibleSelection(root);
		if (next === selection) return;
		if (selection) {
			selection.removeAttribute(SELECTION_ANCHOR);
			if (selection !== active) resize?.unobserve(selection);
		}
		selection = next;
		if (next) {
			next.setAttribute(SELECTION_ANCHOR, "");
			resize?.observe(next);
		}
		// 首次选中才生成伪元素，不从原点滑入；换项维持同一个底色，打断时从在途位置继续。
		root.toggleAttribute("data-list-highlight-selection", next !== null);
	};
	const showHighlight = (next: HTMLElement | null) => {
		const show = next !== null && !next.hasAttribute(PERSISTENT_SELECTION);
		if (show === visible) return;
		visible = show;
		root.setAttribute("data-list-highlight-visible", String(show));
	};

	const setActive = (next: HTMLElement | null) => {
		cancelClear();
		if (next === active) {
			showHighlight(next);
			return false;
		}
		const jump = !active || !root.contains(active);
		if (active) {
			if (active !== selection) resize?.unobserve(active);
			if (mode === "pointer") active.removeAttribute("data-highlighted");
		}
		active = next;
		if (next) {
			if (mode === "pointer") next.setAttribute("data-highlighted", "");
			resize?.observe(next);
			if (jump) root.setAttribute("data-list-highlight-jump", "true");
			if (nativeAnchor && anchor !== next) {
				// 离开时保留旧锚点，让底色在原处淡出；下一项接管时才交换。
				anchor?.removeAttribute("data-list-highlight-anchor");
				next.setAttribute("data-list-highlight-anchor", "");
				anchor = next;
			}
			measureLayer(root, next, "--v-list-hl", nativeAnchor);
			if (jump) {
				// 先提交隐藏底色的起点。否则首次连续换行可能从原点飞入或直接跳到终点。
				void root.offsetWidth;
				root.removeAttribute("data-list-highlight-jump");
			}
		}
		showHighlight(next);
		return true;
	};

	const sync = (deferClear = true): boolean => {
		if (!enabled(root, hovered)) hovered = null;
		if (!enabled(root, focused)) focused = null;
		const next = hovered ?? focused ?? fallbackActiveItem(root);
		if (next || mode !== "focus" || !focusInside || !enabled(root, active))
			return setActive(next);
		// Radix 经过行间空隙时把焦点还给面板；此处停多久，都要从上一行继续滑动。
		if (pointerZone === "inside") {
			cancelClear();
			return false;
		}
		// 键盘换行也可能先聚焦容器，但只需等同帧内的下一次 focusin。
		if (deferClear && pointerZone === "outside") {
			if (!clearFrame)
				clearFrame = requestAnimationFrame(() => {
					clearFrame = 0;
					sync(false);
				});
			return false;
		}
		return setActive(null);
	};

	const pointer = (event: PointerEvent) => {
		if (mode === "active" || event.pointerType === "touch" || event.defaultPrevented) return;
		const item = ownItem(root, event.target);
		if (mode === "focus") {
			const zone = item?.matches(DISABLED) ? "disabled" : "inside";
			if (pointerZone === zone) return;
			pointerZone = zone;
			if (zone === "disabled") {
				focused = null;
				sync(false);
			}
			return;
		}
		if (!item) return;
		const next = item.matches(DISABLED) ? null : item;
		if (next === hovered) return;
		hovered = next;
		sync(false);
	};

	const clearPointer = () => {
		pointerZone = "outside";
		hovered = null;
		sync(false);
	};

	const focus = (event: FocusEvent) => {
		const target = event.type === "focusin" ? event.target : event.relatedTarget;
		focusInside = target instanceof Node && root.contains(target);
		focused = focusTarget(root, target, mode);
		if (focused) hovered = null;
		sync();
	};

	const mutations = new MutationObserver((records) => {
		if (
			records.some(
				(record) =>
					record.attributeName !== "data-list-highlight-active" &&
					record.attributeName !== "data-state",
			)
		) {
			syncSelection();
			measureSelection();
		}
		if (!sync()) measureActive();
	});
	syncSelection();
	measureSelection();
	sync(false);
	resize?.observe(root);
	mutations.observe(root, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: [
			"disabled",
			"aria-disabled",
			"data-disabled",
			"data-list-highlight-active",
			PERSISTENT_SELECTION,
			"data-state",
			"open",
			"hidden",
			"class",
		],
	});
	const listeners = new AbortController();
	const options = { signal: listeners.signal };
	if (mode !== "active") {
		root.addEventListener("pointerover", pointer, options);
		root.addEventListener("pointermove", pointer, options);
		if (!manualPointerLeave) root.addEventListener("pointerleave", clearPointer, options);
		root.addEventListener("focusin", focus, options);
		root.addEventListener("focusout", focus, options);
	}
	return {
		clearPointer,
		detach() {
			listeners.abort();
			cancelClear();
			resize?.disconnect();
			mutations.disconnect();
			if (mode === "pointer") active?.removeAttribute("data-highlighted");
			anchor?.removeAttribute("data-list-highlight-anchor");
			selection?.removeAttribute(SELECTION_ANCHOR);
			root.removeAttribute("data-list-highlight-selection");
			root.removeAttribute("data-list-highlight-visible");
			for (const key of ["x", "y", "width", "height", "radius"]) {
				root.style.removeProperty(`--v-list-hl-${key}`);
				root.style.removeProperty(`--v-list-selection-${key}`);
			}
		},
	};
}

/**
 * 让列表共用一块跟随当前条目的底色，不接管选择、点击或键盘导航。
 *
 * @typeParam T - 挂载滑块的列表根元素，而不是列表项。
 * @param options - 普通列表使用指针模式；焦点由 Radix 管理的菜单使用 `focus` 模式。
 * @returns `ref` 绑定列表根节点；使用 `manualPointerLeave` 时，宿主确认指针离开安全区后调用 `clearPointer`。
 * @example
 * ```tsx
 * function Shortcuts() {
 *   const { ref } = useListHighlight<HTMLElement>();
 *   return (
 *     <nav ref={ref} className="v-list-highlight">
 *       <a data-list-highlight-item="" href="/admin/posts">文章</a>
 *     </nav>
 *   );
 * }
 * ```
 */
export function useListHighlight<T extends HTMLElement = HTMLElement>(
	options: HighlightOptions = {},
) {
	const { mode = "pointer", manualPointerLeave = false } = options;
	const clearRef = useRef<(() => void) | null>(null);
	const clearPointer = useCallback(() => clearRef.current?.(), []);
	const ref: RefCallback<T> = useCallback(
		(root) => {
			if (!root) return;
			const attached = attachListHighlight(root, mode, manualPointerLeave);
			clearRef.current = attached.clearPointer;
			return () => {
				if (clearRef.current === attached.clearPointer) clearRef.current = null;
				attached.detach();
			};
		},
		[mode, manualPointerLeave],
	);
	return { ref, clearPointer };
}

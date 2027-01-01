import { prefersReducedMotion, springSet, springStop, springTo } from "@shared/lib/spring";
import { type ChannelPoint, channelLine, channelPath, waterLevel, waterPath } from "./water-line";

const LEVEL = { stiffness: 150, damping: 21 };
const FOLD = { stiffness: 150, damping: 24.5 };
const WOBBLE = { stiffness: 90, damping: 9 };
/** 换到另一大节后停稳这么久才开合，来回跨节时不会一开一合，毫秒。 */
const SETTLE = 170;
/** 鼠标离开目录后再过这么久才收起别的大节，毫秒。 */
const LEAVE = 260;
/** 目录太长要滚动时，水头停在可见高度的几成处。 */
const HEAD_AT = 0.46;
const CHANNEL_X = 10;
const INDENT = 14;

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const ease = (t: number) => t * t * (3 - 2 * t);

export interface TocElements {
	/** 目录太长时在这里滚动，带上 `data-long`。 */
	host: HTMLElement;
	track: SVGPathElement;
	water: SVGPathElement;
}

export interface TocMotionOptions {
	/** 全部摊开，不跟着阅读位置开合。 */
	expanded: boolean;
}

interface Row {
	element: HTMLElement;
	/** 0 是大节，往下最多两级。 */
	depth: number;
	/** 大节里的小标题相对折叠盒子上沿的位置。 */
	top: number;
	height: number;
}

interface Group {
	fold: HTMLElement | null;
	head: Row;
	children: Row[];
	height: number;
	/** 摊开了几成。 */
	open: number;
	goal: number;
	painted: number;
	paint: () => void;
}

/**
 * 目录的水道：水漫到正在读的地方，只摊开正在读的那一大节。
 *
 * 结构约定：每个大节是 `data-toc-group`，里面的小标题收在 `data-toc-fold`；每条标题是
 * `data-toc-row`，值是深浅。鼠标在目录上时不收起任何一节，手底下的那一行不会跑开。
 */
export function createTocMotion(
	{ host, track, water }: TocElements,
	{ expanded }: TocMotionOptions,
) {
	let rows: Row[] = [];
	/** 每条标题所在的大节，与 `rows` 一一对应。 */
	let owners: Group[] = [];
	let groups: Group[] = [];
	let current = -2;
	let pinned: Group | null = null;
	let hovered = false;
	let long = false;
	let timer = 0;
	let queued = false;
	let disposed = false;
	let scrolled = -1;
	const level = { value: -1, wobble: 0, paint: () => request() };

	const request = () => {
		if (queued) return;
		queued = true;
		queueMicrotask(() => {
			queued = false;
			if (!disposed) paint();
		});
	};

	const paint = () => {
		if (rows.length === 0 || host.clientHeight === 0) return;
		const middle = ({ height, depth }: Row) => Math.min(height, depth ? 34 : 38) / 2;
		const points: ChannelPoint[] = [];
		const centers: number[] = [];
		let y = 0;
		for (const group of groups) {
			const open = clamp(group.open, 0, 1.03);
			const shown = group.height * open;
			if (group.fold && group.painted !== open) {
				group.painted = open;
				group.fold.style.height = `${shown.toFixed(1)}px`;
				group.fold.style.visibility = open < 0.01 ? "hidden" : "visible";
			}
			const headCenter = y + middle(group.head);
			centers.push(headCenter);
			points.push([CHANNEL_X, headCenter]);
			y += group.head.height;
			for (const row of group.children) {
				const center = row.top + middle(row);
				centers.push(y + Math.min(center, shown));
				if (center < shown - 2) {
					const inset = INDENT * row.depth * ease(clamp((shown - center) / 26));
					points.push([CHANNEL_X + inset, y + center]);
				}
			}
			y += shown;
		}
		const line = channelLine(points);
		const at = waterLevel(line, centers, clamp(level.value, -1, rows.length));
		track.setAttribute("d", channelPath(line));
		water.setAttribute("d", waterPath(line, at, Math.abs(level.wobble)));
		if (long && !hovered && !expanded) {
			const visible = host.clientHeight;
			const top = clamp(at - visible * HEAD_AT, 0, Math.max(0, y - visible));
			if (Math.abs(top - scrolled) > 0.5) {
				scrolled = top;
				host.scrollTop = top;
			}
		}
	};

	/** 按开合停稳以后的高度算，动的途中不会忽长忽短。 */
	const judgeLength = () => {
		if (expanded) return;
		const total = groups.reduce(
			(sum, { head, goal, height }) => sum + head.height + goal * height,
			0,
		);
		long = total > Number.parseFloat(getComputedStyle(host).maxHeight) + 4;
		host.toggleAttribute("data-long", long);
	};

	const turn = (group: Group, goal: number, now = false) => {
		if (group.goal === goal && !now) return;
		group.goal = goal;
		if (now) {
			springSet(group, "open", goal);
			request();
		} else {
			springTo(group, "open", goal, FOLD);
		}
	};

	const arrange = (now = false) => {
		const wanted = pinned ?? owners[Math.max(0, current)];
		for (const group of groups) {
			const goal = expanded || group === wanted ? 1 : 0;
			if (hovered && !now && !(goal && pinned === group)) continue;
			turn(group, goal, now);
		}
		judgeLength();
	};
	const arrangeLater = (delay: number) => {
		window.clearTimeout(timer);
		timer = window.setTimeout(() => arrange(), delay);
	};

	const collect = () => {
		for (const group of groups) springStop(group);
		rows = [];
		owners = [];
		groups = [...host.querySelectorAll<HTMLElement>("[data-toc-group]")].map((element) => {
			const [head, ...children] = [
				...element.querySelectorAll<HTMLElement>("[data-toc-row]"),
			].map(
				(row): Row => ({
					element: row,
					depth: Number(row.dataset.tocRow),
					top: 0,
					height: 0,
				}),
			);
			const group: Group = {
				fold: element.querySelector<HTMLElement>("[data-toc-fold]"),
				head,
				children,
				height: 0,
				open: 0,
				goal: 0,
				painted: -1,
				paint: () => request(),
			};
			rows.push(head, ...children);
			for (let index = 0; index <= children.length; index++) owners.push(group);
			return group;
		});
		pinned = null;
	};

	const measure = () => {
		if (host.clientHeight === 0) return;
		for (const group of groups) {
			group.head.height = group.head.element.offsetHeight;
			let top = 0;
			for (const row of group.children) {
				row.top = top;
				row.height = row.element.offsetHeight;
				top += row.height;
			}
			group.height = group.fold?.firstElementChild
				? (group.fold.firstElementChild as HTMLElement).offsetHeight
				: 0;
			group.painted = -1;
		}
		arrange(true);
		request();
	};

	const enter = (event: PointerEvent) => {
		if (event.pointerType === "touch") return;
		hovered = true;
		window.clearTimeout(timer);
	};
	const leave = () => {
		hovered = false;
		arrangeLater(LEAVE);
	};
	if (!expanded) {
		host.addEventListener("pointerenter", enter);
		host.addEventListener("pointerleave", leave);
	}

	return {
		/** 标题换了以后调用，重新认领各行。 */
		collect,
		measure,
		/**
		 * 正在读第几条、这一节读了几成。
		 *
		 * @param index - 还没读到第一条标题时是 -1
		 * @param velocity - 这一帧滚了多少像素，滚得快水头会拉长
		 */
		read(index: number, fraction: number, velocity: number, now = false) {
			if (rows.length === 0) return;
			if (index !== current) {
				const before = owners[Math.max(0, current)];
				const group = owners[Math.max(0, index)];
				current = index;
				if (pinned === group) pinned = null;
				if (now) arrange(true);
				else if (group !== before) arrangeLater(SETTLE);
			}
			if (now) {
				springSet(level, "value", index + fraction);
				request();
			} else {
				springTo(level, "value", index + fraction, LEVEL);
			}
			if (velocity && !prefersReducedMotion()) {
				springSet(level, "wobble", clamp(level.wobble + velocity * 0.0016, -1, 1));
				springTo(level, "wobble", 0, WOBBLE);
			}
		},
		/** 点了某一条：它所在的大节先摊开，留到读到别处为止。 */
		pin(index: number) {
			const group = owners[index];
			if (!group || expanded) return;
			pinned = group;
			window.clearTimeout(timer);
			turn(group, 1);
			if (hovered) judgeLength();
			else arrange();
		},
		dispose() {
			disposed = true;
			window.clearTimeout(timer);
			host.removeEventListener("pointerenter", enter);
			host.removeEventListener("pointerleave", leave);
			springStop(level);
			for (const group of groups) springStop(group);
		},
	};
}

export type TocMotion = ReturnType<typeof createTocMotion>;

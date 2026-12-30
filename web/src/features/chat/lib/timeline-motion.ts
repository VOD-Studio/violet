import { type BubbleBox, boxPath, dropPath, linkPath, neckPath } from "../ui/lake/bubble-path";
import { refreshLakeTint } from "../ui/lake/lake-tint";
import { springSet, springStop, springTo } from "./spring";

/** 消息列表开始由这里画气泡的水形后带上这个标记，气泡自己的底色随之去掉。 */
const SKINNED = "data-lake-skinned";
/** 水形比消息组四周各大出这么多，弹起时不会被裁掉。 */
export const SKIN_BLEED = 24;
const RADIUS = 18;
const TAIL = 5;
/** 左滑到这里松手就回复。 */
const REPLY_AT = 58;
/** 离屏幕这么远以内的消息才跟着动，像素。 */
const NEARBY = 120;

const MAKE_ROOM = { stiffness: 300, damping: 27 };
const RESIZE = { stiffness: 520, damping: 38 };

/** 列表里的一段：一组消息、时间或系统消息。 */
interface Block {
	element: HTMLElement;
	skin: HTMLElement | null;
	/** 对方的头像，跟着最后一条一起左滑。 */
	avatar: HTMLElement | null;
	/** 上次画的水形，没变就不再写。 */
	path: string;
	placed: boolean;
	mine: boolean;
	rows: Row[];
	top: number;
	x: number;
	y: number;
	paint: () => void;
}

interface Row {
	element: HTMLElement;
	bubble: HTMLElement | null;
	block: Block;
	top: number;
	/** 气泡在组里的位置和本来的大小。 */
	box: BubbleBox;
	/** 正在弹动的量：位移、从一角长出来的比例、压扁、左滑、宽高。 */
	x: number;
	y: number;
	grow: number;
	squash: number;
	swipe: number;
	width: number;
	height: number;
	flying: boolean;
	paint: () => void;
}

export interface TimelineMotionOptions {
	/** 滚动区。 */
	viewport: HTMLElement;
	/** 滚动区里装着全部消息的元素。 */
	content: HTMLElement;
	/** 输入框里文字的位置，自己发的消息从这里飞出去。 */
	composer: () => DOMRect | null;
	/** 在湖面上落一滴。 */
	drop: (x: number, y: number, strength: number) => void;
	/** 自己的消息离开输入框时调用，`x` 为屏幕坐标。 */
	onLaunch: (x: number) => void;
}

/** 消息列表的动效：气泡水形、让位、飞入飞出。 */
export interface TimelineMotion {
	/** 列表内容或尺寸变了，在绘制前调用，把旧位置接到新位置。 */
	sync: () => void;
	/** 开始盯着尺寸变化。同一轮里 ResizeObserver 按创建先后通知，要排在调整滚动位置的后面。 */
	watch: () => void;
	/** 左滑露出多少，松手传 0。 */
	swipe: (article: HTMLElement, distance: number) => void;
	dispose: () => void;
}

const round = (value: number) => Math.round(value * 100) / 100;
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => {
	const t = clamp(value);
	return t * t * (3 - 2 * t);
};

/** 元素相对 `ancestor` 的位置，不受 transform 影响。 */
function offsetWithin(element: HTMLElement, ancestor: HTMLElement) {
	let x = 0;
	let y = 0;
	let node: HTMLElement | null = element;
	while (node && node !== ancestor) {
		x += node.offsetLeft;
		y += node.offsetTop;
		node = node.offsetParent as HTMLElement | null;
	}
	return { x, y };
}

function shift(element: HTMLElement, x: number, y: number, scale = 1) {
	const moved = Math.abs(x) > 0.004 || Math.abs(y) > 0.004;
	const scaled = Math.abs(scale - 1) > 0.004;
	element.style.transform =
		moved || scaled
			? `translate(${round(x)}px, ${round(y)}px)${scaled ? ` scale(${round(scale)})` : ""}`
			: "";
}

/** 气泡现在画在哪里、多大，坐标从水形的左上角算起。 */
function shapeOf(row: Row): BubbleBox {
	const grow = Math.max(0.02, row.grow);
	const width = (row.width + row.squash * 5) * grow;
	const height = (row.height - row.squash * 5) * grow;
	const { x, y, width: natural } = row.box;
	return {
		x: (row.block.mine ? x + natural - width : x) + row.x + row.swipe + SKIN_BLEED,
		y: y + row.height - height + row.y + SKIN_BLEED,
		width,
		height,
	};
}

/** 左滑时从气泡右边挤出来的一滴。 */
function swipeDrop(row: Row, shape: BubbleBox): string {
	const pulled = clamp(-row.swipe / REPLY_AT);
	const radius = 17 * smooth(pulled * 1.15);
	const y = shape.y + shape.height / 2;
	const drop = { x: row.box.x + row.box.width - 15 + SKIN_BLEED, y, radius };
	const bubbleRadius = Math.min(RADIUS, shape.height / 2);
	const edge = { x: shape.x + shape.width - bubbleRadius, y, radius: bubbleRadius };
	const icon = row.element.querySelector<HTMLElement>("[data-chat-swipe-reply]");
	if (icon) {
		const origin = offsetWithin(row.element, row.block.element);
		icon.style.left = `${round(drop.x - SKIN_BLEED - origin.x - row.swipe)}px`;
		icon.style.top = `${round(y - SKIN_BLEED - origin.y - row.y)}px`;
	}
	return dropPath(drop) + linkPath(edge, drop, 1.75);
}

function paintRow(row: Row) {
	const { element, bubble, block, box } = row;
	shift(element, row.x + row.swipe, row.y, row.grow);
	element.style.transformOrigin =
		row.grow === 1 ? "" : block.mine ? "100% 100%" : `${round(box.x)}px 100%`;
	if (!bubble) {
		element.style.opacity = row.grow < 1 ? String(round(clamp(row.grow * 1.6 - 0.6))) : "";
		return;
	}
	bubble.style.opacity = row.grow < 1 ? String(round(clamp(row.grow * 1.6 - 0.6))) : "";
	// 外形还没长到位时内容也跟着裁，不会先跑到气泡外面
	const under = Math.max(-9, box.height - row.height);
	const beside = Math.max(-9, box.width - row.width);
	const clipped = under > 0.8 || beside > 0.8;
	bubble.style.clipPath = clipped
		? `inset(-9px ${block.mine ? -9 : round(beside)}px ${round(under)}px ${block.mine ? round(beside) : -9}px)`
		: "";
}

function paintBlock(block: Block) {
	shift(block.element, block.x, block.y);
	for (const row of block.rows) paintRow(row);
	const last = block.rows.at(-1);
	if (block.avatar && last) shift(block.avatar, last.swipe, 0);
	if (!block.skin) return;
	let path = "";
	const shapes = block.rows.map(shapeOf);
	block.rows.forEach((row, index) => {
		if (!row.bubble) return;
		const shape = shapes[index];
		const tail = row.bubble.dataset.tail === "true" ? TAIL : RADIUS;
		path += boxPath(shape, [
			RADIUS,
			RADIUS,
			block.mine ? tail : RADIUS,
			block.mine ? RADIUS : tail,
		]);
		const next = block.rows[index + 1];
		if (next?.bubble && !("chatBreak" in next.element.dataset)) {
			path += neckPath(shape, shapes[index + 1], block.mine);
		}
		if (row.swipe < -1) path += swipeDrop(row, shape);
	});
	if (path === block.path) return;
	block.path = path;
	block.skin.style.clipPath = path ? `path("${path}")` : "";
	block.skin.style.visibility = path ? "visible" : "hidden";
}

export function createTimelineMotion({
	viewport,
	content,
	composer,
	drop,
	onLaunch,
}: TimelineMotionOptions): TimelineMotion {
	const blocks = new Map<HTMLElement, Block>();
	const rows = new Map<HTMLElement, Row>();
	const timers = new Set<number>();
	let observer: ResizeObserver | null = null;
	let scrolled = viewport.scrollTop;
	let contentTop = 0;
	let contentWidth = 0;
	let started = false;

	const onScroll = () => {
		scrolled = viewport.scrollTop;
	};
	const later = (run: () => void, delay: number) => {
		const timer = window.setTimeout(() => {
			timers.delete(timer);
			run();
		}, delay);
		timers.add(timer);
	};
	const settled = () => refreshLakeTint(viewport);

	const createBlock = (element: HTMLElement): Block => {
		const block: Block = {
			element,
			skin: element.querySelector<HTMLElement>(":scope > [data-chat-bubble-skin]"),
			avatar: element.querySelector<HTMLElement>(":scope > [data-chat-group-avatar]"),
			path: "",
			placed: false,
			mine: element.dataset.chatGroup === "mine",
			rows: [],
			top: 0,
			x: 0,
			y: 0,
			paint: () => paintBlock(block),
		};
		return block;
	};
	const createRow = (element: HTMLElement, block: Block): Row => ({
		element,
		bubble: null,
		block,
		top: 0,
		box: { x: 0, y: 0, width: 0, height: 0 },
		x: 0,
		y: 0,
		grow: 1,
		squash: 0,
		swipe: 0,
		width: 0,
		height: 0,
		flying: false,
		paint: () => block.paint(),
	});

	/** 让元素表跟上 DOM，返回新出现的消息。 */
	const collect = () => {
		const fresh: Row[] = [];
		const seenRows = new Set<HTMLElement>();
		const elements = [...content.children] as HTMLElement[];
		for (const element of elements) {
			let block = blocks.get(element);
			if (!block) {
				block = createBlock(element);
				blocks.set(element, block);
			}
			block.rows = [];
			for (const article of element.querySelectorAll<HTMLElement>(":scope > article")) {
				let row = rows.get(article);
				if (!row || row.block !== block) {
					if (row) springStop(row);
					row = createRow(article, block);
					rows.set(article, row);
					fresh.push(row);
				}
				seenRows.add(article);
				block.rows.push(row);
			}
		}
		const present = new Set(elements);
		for (const [element, block] of blocks) {
			if (present.has(element)) continue;
			springStop(block);
			blocks.delete(element);
		}
		for (const [element, row] of rows) {
			if (seenRows.has(element)) continue;
			springStop(row);
			if (row.bubble) observer?.unobserve(row.bubble);
			rows.delete(element);
		}
		return fresh;
	};

	/** 只读布局，全部读完再写。 */
	const measure = () => {
		const next = new Map<Block | Row, number>();
		const boxes = new Map<Row, BubbleBox>();
		for (const block of blocks.values()) {
			next.set(block, block.element.offsetTop);
			for (const row of block.rows) {
				const bubble = row.element.querySelector<HTMLElement>(
					"[data-chat-bubble-theme='lake']",
				);
				if (bubble !== row.bubble) {
					if (row.bubble) observer?.unobserve(row.bubble);
					if (bubble) observer?.observe(bubble);
					row.bubble = bubble;
					row.width = 0;
				}
				next.set(row, row.element.offsetTop);
				if (bubble) {
					boxes.set(row, {
						...offsetWithin(bubble, block.element),
						width: bubble.offsetWidth,
						height: bubble.offsetHeight,
					});
				}
			}
		}
		return { next, boxes };
	};

	const launch = (row: Row) => {
		const from = composer();
		const area = content.getBoundingClientRect();
		const x = area.left + row.block.element.offsetLeft + row.box.x;
		const y = area.top + row.block.top + (row.bubble ? row.box.y : row.top);
		springSet(row, "x", from ? from.left - 11 - x : 60);
		springSet(row, "y", from ? from.top - y : 70);
		row.squash = -2.4;
		row.flying = true;
		row.block.element.style.zIndex = "9";
		springTo(row, "x", 0, { stiffness: 210, damping: 25 });
		springTo(row, "y", 0, {
			stiffness: 250,
			damping: 25,
			onDone: () => {
				row.flying = false;
				if (!row.block.rows.some(({ flying }) => flying)) {
					row.block.element.style.zIndex = "";
				}
				settled();
			},
		});
		springTo(row, "squash", 0, { stiffness: 150, damping: 8 });
		onLaunch((from ? from.left : x) + Math.min(120, row.box.width) / 2);
		later(() => {
			const box = (row.bubble ?? row.element).getBoundingClientRect();
			drop(box.right - 20, box.top + box.height / 2, 9);
		}, 230);
	};
	const arrive = (row: Row) => {
		springSet(row, "grow", 0.1);
		springTo(row, "grow", 1, { stiffness: 340, damping: 24, onDone: settled });
		later(() => {
			const box = row.block.element.getBoundingClientRect();
			drop(row.block.mine ? box.right - 20 : box.left + 18, box.bottom - 18, 6);
		}, 60);
	};

	function sync() {
		const fresh = collect();
		const { next, boxes } = measure();
		const width = content.clientWidth;
		const view = viewport.clientHeight;
		const scroll = viewport.scrollTop;
		const top =
			content.getBoundingClientRect().top - viewport.getBoundingClientRect().top + scroll;
		const still = !started || document.hidden || width !== contentWidth;
		/** 屏幕上往下移了多少，新旧位置之差。 */
		const travelled = contentTop - scrolled - (top - scroll);
		const known = new Set(fresh);
		const moved = new Set<Block>();
		for (const block of blocks.values()) {
			const position = next.get(block) ?? 0;
			const onScreen = position + top - scroll;
			const near =
				onScreen < view + NEARBY && onScreen + block.element.offsetHeight > -NEARBY;
			const old = block.top;
			const distance = old + travelled - position;
			block.top = position;
			if (!block.placed) block.placed = true;
			else if (still || !near || Math.abs(distance + block.y) > view) {
				springSet(block, "y", 0);
				moved.add(block);
			} else if (Math.abs(distance) > 0.5) {
				springSet(block, "y", block.y + distance);
				springTo(block, "y", 0, { ...MAKE_ROOM, onDone: settled });
				moved.add(block);
			}
			for (const row of block.rows) {
				const rowTop = next.get(row) ?? 0;
				const inside = row.top - rowTop;
				row.top = rowTop;
				const box = boxes.get(row);
				if (box) {
					const first = row.width === 0;
					row.box = box;
					for (const key of ["width", "height"] as const) {
						if (first || still || !near) springSet(row, key, box[key]);
						else if (Math.abs(box[key] - row[key]) > 0.5) {
							springTo(row, key, box[key], RESIZE);
						}
					}
				}
				if (known.has(row)) continue;
				if (still) springSet(row, "y", 0);
				else if (near && Math.abs(inside) > 0.5) {
					springSet(row, "y", row.y + inside);
					springTo(row, "y", 0, MAKE_ROOM);
				}
			}
		}
		for (const row of fresh) {
			const enter = row.element.dataset.chatEnter;
			if (still || !enter) continue;
			const onScreen = top + row.block.top + row.top - scroll;
			if (onScreen > view || onScreen < 0) continue;
			if (enter === "send") launch(row);
			else arrive(row);
		}
		for (const block of blocks.values()) block.paint();
		scrolled = scroll;
		contentTop = top;
		contentWidth = width;
		if (!started && rows.size > 0) {
			started = true;
			content.setAttribute(SKINNED, "");
		}
		if (moved.size > 0) settled();
	}

	viewport.addEventListener("scroll", onScroll, { passive: true });
	sync();

	return {
		sync,
		watch() {
			observer = new ResizeObserver(sync);
			observer.observe(content);
			for (const { bubble } of rows.values()) if (bubble) observer.observe(bubble);
		},
		swipe(article, distance) {
			const row = rows.get(article);
			if (!row) return;
			if (distance > 0) {
				springSet(row, "swipe", -distance);
				row.paint();
				return;
			}
			if (row.swipe <= -REPLY_AT) {
				const box = article.getBoundingClientRect();
				drop(box.right - 15, box.top + box.height / 2, 7);
			}
			springTo(row, "swipe", 0, { stiffness: 340, damping: 22 });
		},
		dispose() {
			viewport.removeEventListener("scroll", onScroll);
			observer?.disconnect();
			for (const timer of timers) window.clearTimeout(timer);
			for (const block of blocks.values()) springStop(block);
			for (const row of rows.values()) springStop(row);
			content.removeAttribute(SKINNED);
		},
	};
}

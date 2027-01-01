import { prefersReducedMotion, springSet, springStop, springTo } from "@shared/lib/spring";
import {
	type BubbleBox,
	boxPath,
	budNeckPath,
	dropPath,
	linkPath,
	neckPath,
} from "@shared/lib/water/water-path";
import { refreshLakeTint } from "../ui/lake/lake-tint";

/** 消息列表开始由这里画气泡的水形后带上这个标记，气泡自己的底色随之去掉。 */
const SKINNED = "data-lake-skinned";
/** 底色由水形画的回应带上这个标记，自己不再垫底。 */
const PAINTED_BUD = "data-lake-bud";
/** 水形比消息组四周各大出这么多，弹起时不会被裁掉。 */
export const SKIN_BLEED = 24;
const RADIUS = 18;
const TAIL = 5;
/** 左滑到这里松手就回复。 */
const REPLY_AT = 58;
/** 离屏幕这么远以内的消息才跟着动，像素。 */
const NEARBY = 120;

/** 给新内容让位的弹簧。 */
const MAKE_ROOM = { stiffness: 300, damping: 27 };
const RESIZE = { stiffness: 520, damping: 38 };

const BUD_RADIUS = 15.5;
/** 回应胶囊叠进气泡下沿的高度。 */
const BUD_OVERLAP = 5;
/** 胶囊和气泡接缝处的弧线半径。 */
const BUD_FILLET = 6;
/** 没挨着气泡的胶囊靠水颈连到旁边一颗，隔开超过半径之和的这么多倍就断开。 */
const BUD_REACH = 1.3;
/** 表情飞过来时，超过这么久没等到胶囊就作罢，毫秒。 */
const FLIGHT_WAIT = 1500;

/** 换会话时跟着浮上来的消息组数。 */
const ENTERING_BLOCKS = 7;
/** 连着换会话快过这个间隔，就不再播上一个会话的退场，毫秒。 */
const FAST_SWITCH = 420;
let lastLeave = Number.NEGATIVE_INFINITY;

/** 挂在气泡下沿的一个回应。 */
interface Bud {
	element: HTMLElement;
	block: Block;
	box: BubbleBox;
	/** 紧贴气泡的第一排才和气泡连成一块。 */
	attached: boolean;
	size: number;
	paint: () => void;
}

/** 正在往消息上飞的表情。 */
interface Flight {
	article: HTMLElement;
	key: string;
	from: DOMRect;
	glyph: Node;
	expires: number;
}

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
	buds: Map<HTMLElement, Bud>;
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
	/** 从另一个会话换过来的，第一次有消息时依次浮上来。 */
	entering: boolean;
	/** 自己的消息离开输入框时调用，`x` 为屏幕坐标。 */
	onLaunch: (x: number) => void;
}

/** 正在展开或收起的一块。 */
export interface TimelineFold {
	/** 还剩多少没走，从 1 到 0；下面的消息和整列都按它让位。 */
	follow: (rest: number) => void;
	/** 走完了，或者要改由另一次接手。 */
	end: () => void;
}

/** 消息列表的动效：气泡水形、让位、飞入飞出。 */
export interface TimelineMotion {
	/** 列表内容或尺寸变了，在绘制前调用，把旧位置接到新位置。 */
	sync: () => void;
	/** 开始盯着尺寸变化。同一轮里 ResizeObserver 按创建先后通知，要排在调整滚动位置的后面。 */
	watch: () => void;
	/** 左滑露出多少，松手传 0。 */
	swipe: (article: HTMLElement, distance: number) => void;
	/** 自己回应了一条消息：有 `from` 时表情先从那里飞过去，再落成胶囊。 */
	react: (article: HTMLElement, key: string, from?: HTMLElement) => void;
	/** 胶囊缩回气泡里，缩完调用 `done`。 */
	retract: (bud: HTMLElement, done: () => void) => void;
	/** `article` 里有一块要展开或收起，在高度改变之前调用；期间让位不用自己的弹簧。 */
	fold: (article: HTMLElement, open: boolean) => TimelineFold;
	/** 气泡压一下再弹回来，编辑保存后用。 */
	bump: (article: HTMLElement) => void;
	/** 跳到这条消息后：气泡抖一下，水面从它荡开。 */
	pulse: (article: HTMLElement) => void;
	/** 会话要换走了：留一份看得见的消息在原处淡出，`dispose` 之前、元素还在页面上时调用。 */
	leave: () => void;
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

/** 一条消息的回应：胶囊、和气泡的接缝，以及够不着气泡的胶囊连到旁边一颗的水颈。 */
function budsPath(row: Row, shape: BubbleBox, radii: readonly [number, number, number, number]) {
	let path = "";
	const hanging: { pill: BubbleBox; joined: boolean }[] = [];
	for (const { box, size, attached } of row.buds.values()) {
		if (size < 0.05) continue;
		const width = box.width * size;
		const height = box.height * size;
		const pill = {
			x: box.x + SKIN_BLEED + row.x + row.swipe + (box.width - width) / 2,
			y: attached ? shape.y + shape.height - BUD_OVERLAP : box.y + SKIN_BLEED + row.y,
			width,
			height,
		};
		path += boxPath(pill, [BUD_RADIUS, BUD_RADIUS, BUD_RADIUS, BUD_RADIUS]);
		if (!attached) continue;
		const neck = budNeckPath(shape, radii, pill, BUD_FILLET * Math.min(1, size));
		path += neck;
		hanging.push({ pill, joined: neck !== "" });
	}
	hanging.sort((a, b) => a.pill.x - b.pill.x);
	hanging.forEach(({ pill, joined }, index) => {
		const next = hanging[index + 1];
		if (!next || (joined && next.joined)) return;
		const radius = Math.min(BUD_RADIUS, pill.height / 2);
		const nextRadius = Math.min(BUD_RADIUS, next.pill.height / 2);
		path += linkPath(
			{ x: pill.x + pill.width - radius, y: pill.y + pill.height / 2, radius },
			{
				x: next.pill.x + nextRadius,
				y: next.pill.y + next.pill.height / 2,
				radius: nextRadius,
			},
			BUD_REACH,
		);
	});
	return path;
}

function paintBuds(row: Row) {
	// 气泡还在长高时，下沿的胶囊跟着它走
	const lift = row.bubble ? row.height - row.box.height : 0;
	for (const { element, size } of row.buds.values()) shift(element, 0, lift, size);
}

function paintRow(row: Row) {
	const { element, bubble, block, box } = row;
	paintBuds(row);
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
	if (block.y === 0 && block.element.style.willChange) block.element.style.willChange = "";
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
		const radii = [
			RADIUS,
			RADIUS,
			block.mine ? tail : RADIUS,
			block.mine ? RADIUS : tail,
		] as const;
		path += boxPath(shape, radii) + budsPath(row, shape, radii);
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

/**
 * 展开时整列往上让的那一段：下面还有地方时先不动，边缘快碰到输入框了才慢慢往上推。
 *
 * @param part - 露出来多少，0 到 1
 * @param room - 露到多少时下面就没有地方了
 */
function liftedAt(part: number, room: number) {
	const bend = (at: number) => (at - room + Math.hypot(at - room, 0.16)) / 2;
	return (bend(part) - bend(0)) / (bend(1) - bend(0));
}

interface Folding {
	article: HTMLElement;
	open: boolean;
	/** 还剩多少没走，和上次量布局时还剩多少。 */
	rest: number;
	from: number;
	/** 整列要让的距离，和每一段、每一行另外要让的。 */
	lift: number;
	room: number;
	blocks: Map<Block, number>;
	rows: Map<Row, number>;
}

export function createTimelineMotion({
	viewport,
	content,
	composer,
	drop,
	entering,
	onLaunch,
}: TimelineMotionOptions): TimelineMotion {
	const blocks = new Map<HTMLElement, Block>();
	const rows = new Map<HTMLElement, Row>();
	const timers = new Set<number>();
	const flights = new Set<Flight>();
	const flyers = new Set<HTMLElement>();
	let observer: ResizeObserver | null = null;
	let scrolled = viewport.scrollTop;
	let contentTop = 0;
	let contentWidth = 0;
	let started = false;
	let folding: Folding | null = null;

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
		buds: new Map(),
		paint: () => block.paint(),
	});

	/**
	 * 让元素表跟上 DOM，返回新出现的消息。
	 *
	 * 一组中间的消息变成说明行后，后半组会换成新元素，`moved` 记下它们原来在列表里的高度。
	 */
	const collect = () => {
		const fresh: Row[] = [];
		const moved = new Map<Block, number>();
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
		const incoming = new Map(fresh.map((row) => [row.element.dataset.testid, row]));
		for (const [element, row] of rows) {
			if (seenRows.has(element)) continue;
			const next = element.dataset.testid && incoming.get(element.dataset.testid);
			if (next && !moved.has(next.block)) {
				if (next.block.rows[0] === next) {
					moved.set(next.block, row.block.top + row.block.y + row.top + row.y);
				}
			}
			springStop(row);
			if (row.bubble) observer?.unobserve(row.bubble);
			rows.delete(element);
		}
		return { fresh, moved };
	};

	/** 量好一条消息的回应，返回新长出来的。 */
	const measureBuds = (row: Row) => {
		const fresh: Bud[] = [];
		const elements = row.element.querySelectorAll<HTMLElement>("[data-chat-bud]");
		const present = new Set(elements);
		for (const [element, bud] of row.buds) {
			if (present.has(element)) continue;
			springStop(bud);
			row.buds.delete(element);
		}
		let line: number | null = null;
		for (const element of elements) {
			let bud = row.buds.get(element);
			if (!bud) {
				bud = {
					element,
					block: row.block,
					box: { x: 0, y: 0, width: 0, height: 0 },
					attached: false,
					size: 1,
					paint: () => row.paint(),
				};
				row.buds.set(element, bud);
				fresh.push(bud);
			}
			bud.box = {
				...offsetWithin(element, row.block.element),
				width: element.offsetWidth,
				height: element.offsetHeight,
			};
			element.toggleAttribute(PAINTED_BUD, row.bubble !== null && row.block.skin !== null);
			line ??= bud.box.y;
			bud.attached = row.bubble !== null && bud.box.y === line;
		}
		return fresh;
	};

	/** 只读布局，全部读完再写。 */
	const measure = () => {
		const sprouts = new Map<Row, Bud[]>();
		const next = new Map<Block | Row, number>();
		const boxes = new Map<Row, BubbleBox>();
		for (const block of blocks.values()) {
			next.set(block, block.element.offsetTop);
			for (const row of block.rows) {
				const bubble = row.element.querySelector<HTMLElement>("[data-chat-bubble]");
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
				const buds = measureBuds(row);
				if (buds.length > 0) sprouts.set(row, buds);
			}
		}
		return { next, boxes, sprouts };
	};

	/** 表情落到气泡上：胶囊弹一下，气泡跟着压扁，湖面溅起一滴。 */
	const land = (row: Row, bud: Bud) => {
		springSet(bud, "size", Math.max(0.2, bud.size));
		springTo(bud, "size", 1, { stiffness: 420, damping: 14, velocity: 7 });
		springSet(row, "squash", 0.9);
		springTo(row, "squash", 0, { stiffness: 200, damping: 8 });
		const box = bud.element.getBoundingClientRect();
		const area = viewport.getBoundingClientRect();
		if (box.top > area.bottom || box.bottom < area.top) return;
		drop(box.left + box.width / 2, box.top + 14, 6);
	};
	const fly = ({ from, glyph }: Flight, row: Row, bud: Bud) => {
		const panel = viewport.closest<HTMLElement>("[data-chat-panel]");
		if (!panel || prefersReducedMotion()) {
			land(row, bud);
			return;
		}
		const area = panel.getBoundingClientRect();
		// 缩着的胶囊以上边的中点为准，横向中心和上沿都不变
		const box = bud.element.getBoundingClientRect();
		const start = {
			x: from.left + from.width / 2 - area.left,
			y: from.top + from.height / 2 - area.top,
		};
		const end = {
			x: box.left + box.width / 2 - 8 - area.left,
			y: box.top + bud.box.height / 2 - area.top,
		};
		const flyer = document.createElement("span");
		flyer.setAttribute("aria-hidden", "true");
		flyer.dataset.chatReactionFlyer = "";
		flyer.append(glyph);
		panel.append(flyer);
		flyers.add(flyer);
		const path = {
			t: 0,
			paint: () => {
				const t = clamp(path.t);
				const arc = Math.sin(t * Math.PI);
				const x = start.x + (end.x - start.x) * t - 15;
				const y = start.y + (end.y - start.y) * t - arc * 70 - 14;
				const scale = 1.15 - 0.47 * t + arc * 0.7;
				flyer.style.transform = `translate(${round(x)}px, ${round(y)}px) scale(${round(scale)})`;
				if (path.t <= 0.93 || !flyers.delete(flyer)) return;
				flyer.remove();
				if (bud.element.isConnected) land(row, bud);
			},
		};
		path.paint();
		springTo(path, "t", 1, { stiffness: 130, damping: 21 });
	};
	/** 等在路上的表情找到了自己的胶囊就起飞。 */
	const takeOff = (row: Row) => {
		for (const flight of flights) {
			if (flight.expires < performance.now()) flights.delete(flight);
			if (flight.article !== row.element) continue;
			for (const bud of row.buds.values()) {
				if (bud.element.dataset.chatBud !== flight.key) continue;
				flights.delete(flight);
				fly(flight, row, bud);
				return bud;
			}
		}
		return null;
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

	const veil = {
		opacity: 1,
		paint: () => {
			content.style.willChange = veil.opacity > 0.995 ? "" : "opacity";
			content.style.opacity = veil.opacity > 0.995 ? "" : String(round(clamp(veil.opacity)));
		},
	};
	/** 屏幕里最后几组依次从下面浮上来。 */
	const enter = (top: number, view: number) => {
		const visible = [...blocks.values()].filter(
			(block) => block.top + block.element.offsetHeight + top > 0 && block.top + top < view,
		);
		visible
			.slice(-ENTERING_BLOCKS)
			.reverse()
			.forEach((block, index) => {
				// 单独成层，浮上来的途中只移动，不逐帧重画
				block.element.style.willChange = "transform";
				springSet(block, "y", 34 + index * 5);
				springTo(block, "y", 0, {
					...MAKE_ROOM,
					delay: 40 + index * 14,
					onDone: settled,
				});
			});
		if (window.innerWidth < 768) return;
		springSet(veil, "opacity", 0);
		springTo(veil, "opacity", 1, { stiffness: 300, damping: 34, delay: 50 });
		veil.paint();
	};

	/** 从眼下的位置起，改由展开的那一块带着走。 */
	const takeOver = (fold: Folding, pulled: Map<Block, number>) => {
		const own = blocks.get(fold.article.parentElement as HTMLElement);
		fold.from = Math.max(0.001, fold.rest);
		fold.lift = (own && pulled.get(own)) ?? 0;
		fold.blocks = new Map([...pulled].map(([block, y]) => [block, y - fold.lift]));
		const pushed = Math.max(0, ...[...fold.blocks.values()].map(Math.abs));
		fold.room = clamp(1 - Math.abs(fold.lift) / Math.max(1, pushed));
		for (const block of pulled.keys()) springStop(block);
		fold.rows = new Map();
		for (const row of own?.rows ?? []) {
			if (Math.abs(row.y) < 0.5) continue;
			fold.rows.set(row, row.y);
			springSet(row, "y", row.y);
		}
		placeFold(fold);
	};
	const placeFold = (fold: Folding) => {
		const part = clamp(fold.rest / fold.from);
		const lifted = fold.open ? 1 - liftedAt(1 - part, fold.room) : liftedAt(part, fold.room);
		for (const [block, y] of fold.blocks) {
			block.y = fold.lift * lifted + y * part;
			// 走到头时位置回零，和没动过一样
			if (Math.abs(block.y) < 0.02) block.y = 0;
		}
		for (const [row, y] of fold.rows) row.y = y * part;
		for (const block of fold.blocks.keys()) block.paint();
	};

	function sync() {
		const { fresh, moved: carried } = collect();
		// 赶在量布局之前，免得量完再改一遍全部气泡的样式
		if (!started && rows.size > 0) content.setAttribute(SKINNED, "");
		const { next, boxes, sprouts } = measure();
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
		const pulled = new Map<Block, number>();
		let rowMoved = false;
		for (const block of blocks.values()) {
			const position = next.get(block) ?? 0;
			const onScreen = position + top - scroll;
			const near =
				onScreen < view + NEARBY && onScreen + block.element.offsetHeight > -NEARBY;
			const from = carried.get(block);
			if (from !== undefined) {
				block.placed = true;
				block.top = from - (next.get(block.rows[0]) ?? 0);
			}
			const old = block.top;
			const distance = old + travelled - position;
			block.top = position;
			if (folding && near && !still && block.placed) pulled.set(block, block.y + distance);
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
					rowMoved = true;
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
		for (const [row, buds] of sprouts) {
			if (still || known.has(row)) continue;
			for (const bud of buds) springSet(bud, "size", 0);
			const flown = takeOff(row);
			for (const bud of buds) {
				if (bud !== flown) land(row, bud);
			}
		}
		if (!started && rows.size > 0 && entering && !document.hidden) enter(top - scroll, view);
		// 高度没变时不接手：展开的那一块还没排好版
		if (folding && (moved.size > 0 || rowMoved)) takeOver(folding, pulled);
		for (const block of blocks.values()) block.paint();
		scrolled = scroll;
		contentTop = top;
		contentWidth = width;
		if (!started && rows.size > 0) {
			started = true;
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
		react(article, key, from) {
			const row = rows.get(article);
			if (!row) return;
			if (!from) {
				for (const bud of row.buds.values()) {
					if (bud.element.dataset.chatBud === key) land(row, bud);
				}
				return;
			}
			const glyph = (from.querySelector("img") ?? from).cloneNode(true);
			flights.add({
				article,
				key,
				from: from.getBoundingClientRect(),
				glyph: glyph instanceof HTMLImageElement ? glyph : new Text(from.textContent ?? ""),
				expires: performance.now() + FLIGHT_WAIT,
			});
			// 别人已经回应过同一个表情，胶囊本来就在
			takeOff(row);
		},
		retract(element, done) {
			for (const row of rows.values()) {
				const bud = row.buds.get(element);
				if (!bud) continue;
				springTo(bud, "size", 0, { stiffness: 600, damping: 44, onDone: done });
				return;
			}
			done();
		},
		fold(article, open) {
			const mine: Folding = {
				article,
				open,
				rest: 1,
				from: 1,
				lift: 0,
				room: 1,
				blocks: new Map(),
				rows: new Map(),
			};
			folding = mine;
			return {
				follow(rest) {
					mine.rest = rest;
					if (folding === mine) placeFold(mine);
				},
				end() {
					if (folding !== mine) return;
					folding = null;
					settled();
				},
			};
		},
		bump(article) {
			const row = rows.get(article);
			if (!row) return;
			springSet(row, "squash", 1.4);
			springTo(row, "squash", 0, { stiffness: 170, damping: 7 });
		},
		pulse(article) {
			const row = rows.get(article);
			if (!row || prefersReducedMotion()) return;
			const box = (row.bubble ?? article).getBoundingClientRect();
			drop(box.left + box.width / 2, box.top + box.height / 2, 15);
			springSet(row, "squash", 1.6);
			springTo(row, "squash", 0, { stiffness: 170, damping: 7, velocity: -30 });
		},
		leave() {
			const now = performance.now();
			const fast = now - lastLeave < FAST_SWITCH;
			lastLeave = now;
			const host = viewport.closest<HTMLElement>("[data-chat-panel]")?.parentElement;
			const frame = host?.offsetParent?.getBoundingClientRect();
			if (!host || !frame || fast || !started) return;
			if (document.hidden || prefersReducedMotion() || window.innerWidth < 768) return;
			const area = viewport.getBoundingClientRect();
			const inner = content.getBoundingClientRect();
			const place = (element: HTMLElement, x: number, y: number, width: number) =>
				Object.assign(element.style, {
					position: "absolute",
					left: `${round(x)}px`,
					top: `${round(y)}px`,
					width: `${round(width)}px`,
					margin: "0",
				});
			const ghost = viewport.cloneNode(false) as HTMLElement;
			const list = content.cloneNode(false) as HTMLElement;
			for (const block of blocks.values()) {
				const y = inner.top - area.top + block.top;
				if (y > area.height || y + block.element.offsetHeight < 0) continue;
				const copy = block.element.cloneNode(true) as HTMLElement;
				place(copy, block.element.offsetLeft, block.top, block.element.offsetWidth);
				for (const node of copy.querySelectorAll("[data-testid]")) {
					node.removeAttribute("data-testid");
				}
				list.append(copy);
			}
			place(list, inner.left - area.left, inner.top - area.top, inner.width);
			place(ghost, area.left - frame.left, area.top - frame.top, area.width);
			list.style.height = `${round(inner.height)}px`;
			ghost.style.height = `${round(area.height)}px`;
			ghost.style.overflow = "hidden";
			ghost.setAttribute("aria-hidden", "true");
			ghost.removeAttribute("data-testid");
			ghost.dataset.chatLeaving = "";
			ghost.style.willChange = "opacity, transform";
			ghost.inert = true;
			ghost.append(list);
			// 排在前面，新的消息盖在它上面
			host.prepend(ghost);
			const fade = {
				opacity: 1,
				paint: () => {
					ghost.style.opacity = String(round(clamp(fade.opacity)));
					ghost.style.transform = `translateY(${round((1 - fade.opacity) * -18)}px)`;
				},
			};
			springTo(fade, "opacity", 0, {
				stiffness: 2000,
				damping: 90,
				onDone: () => ghost.remove(),
			});
		},
		dispose() {
			springStop(veil);
			content.style.opacity = "";
			content.style.willChange = "";
			for (const flyer of flyers) flyer.remove();
			viewport.removeEventListener("scroll", onScroll);
			observer?.disconnect();
			for (const timer of timers) window.clearTimeout(timer);
			for (const block of blocks.values()) springStop(block);
			for (const row of rows.values()) {
				springStop(row);
				for (const bud of row.buds.values()) {
					springStop(bud);
					bud.element.removeAttribute(PAINTED_BUD);
				}
			}
			content.removeAttribute(SKINNED);
		},
	};
}

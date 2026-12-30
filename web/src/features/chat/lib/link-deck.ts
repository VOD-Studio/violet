import {
	type AnimationPlaybackControls,
	animate,
	type MotionValue,
	motionValue,
} from "motion/react";

/** 从上往下能看到的张数，再下面的叠在最底下不显示。 */
const VISIBLE = 3;
const STEP_Y = 11;
const STEP_SCALE = 0.055;
/** 推开超过宽度的这个比例，松手就翻过去。 */
const FAR = 0.3;
const FLICK = 420;
const EXIT_GAP = 16;

type Direction = 1 | -1;
type Pose = "x" | "y" | "scale" | "rotate" | "opacity";

/** 一张卡片的位置，直接交给 `motion` 元素的 `style`。 */
export type DeckCard = Record<Pose | "zIndex", MotionValue<number>>;

const pose = (rank: number) => {
	const depth = Math.min(rank, VISIBLE);
	return {
		y: depth * STEP_Y,
		scale: 1 - depth * STEP_SCALE,
		opacity: rank >= VISIBLE ? 0 : 1,
	};
};

const mix = (from: number, to: number, t: number) => from + (to - from) * t;
const smooth = (value: number) => {
	const t = Math.min(1, Math.max(0, value));
	return t * t * (3 - 2 * t);
};

/** 从上到下的次序：往前翻时第二张是下一个，往回翻时换成上一个。 */
export function deckOrder(count: number, top: number, direction: Direction): number[] {
	const order = [top];
	for (let rank = 1; rank < count; rank++) {
		const step = direction > 0 ? rank : rank === 1 ? -1 : rank - 1;
		order.push((top + step + count) % count);
	}
	return order;
}

/**
 * 一摞卡片的运动。拖着最上面一张走，底下的跟着往前；推出边就换到最底下。
 *
 * @param width - 当前卡片区宽度
 * @param onTop - 最上面一张换了
 */
export function createLinkDeck(
	count: number,
	width: () => number,
	reduced: () => boolean,
	onTop: (index: number) => void,
) {
	const cards: DeckCard[] = Array.from({ length: count }, () => ({
		x: motionValue(0),
		y: motionValue(0),
		scale: motionValue(1),
		rotate: motionValue(0),
		opacity: motionValue(1),
		zIndex: motionValue(0),
	}));
	const running = new Map<MotionValue<number>, AnimationPlaybackControls>();
	const leaving = new Set<number>();
	let top = 0;
	let direction: Direction = 1;
	let held = false;

	const stop = (value: MotionValue<number>) => {
		running.get(value)?.stop();
		running.delete(value);
	};
	const jump = (value: MotionValue<number>, to: number) => {
		stop(value);
		value.jump(to);
	};
	const spring = (
		value: MotionValue<number>,
		to: number,
		options: { stiffness: number; damping: number; velocity?: number },
	) => {
		stop(value);
		if (reduced()) {
			value.jump(to);
			return;
		}
		running.set(value, animate(value, to, { type: "spring", ...options }));
	};

	const settle = (instant = false) => {
		deckOrder(count, top, direction).forEach((index, rank) => {
			if (leaving.has(index)) return;
			const card = cards[index];
			card.zIndex.set(count - rank);
			if (rank === 0 && held) return;
			const target = { x: 0, rotate: 0, ...pose(rank) };
			for (const key of Object.keys(target) as (keyof typeof target)[]) {
				if (instant) jump(card[key], target[key]);
				else spring(card[key], target[key], { stiffness: 300, damping: 31 });
			}
		});
	};

	/** 上面那张推开多少，底下的就往前走多少。 */
	const follow = () => {
		const x = cards[top].x.get();
		const next = x > 0 ? -1 : x < 0 ? 1 : direction;
		if (next !== direction && count > 2) {
			direction = next;
			settle(true);
		}
		const t = smooth(Math.abs(x) / (width() * 0.62));
		deckOrder(count, top, direction).forEach((index, rank) => {
			if (rank === 0 || leaving.has(index)) return;
			const from = pose(rank);
			const to = pose(rank - 1);
			for (const key of ["y", "scale", "opacity"] as const) {
				jump(cards[index][key], mix(from[key], to[key], t));
			}
		});
	};

	/** 已经出了边，放回它在底下的位置。 */
	const tuck = (index: number) => {
		if (!leaving.delete(index)) return;
		const card = cards[index];
		const rank = deckOrder(count, top, direction).indexOf(index);
		const place = pose(rank);
		jump(card.x, 0);
		jump(card.rotate, 0);
		jump(card.y, place.y - 9);
		jump(card.scale, place.scale - 0.04);
		jump(card.opacity, 0);
		settle();
	};

	const leave = (side: Direction, velocity: number) => {
		const index = top;
		const card = cards[index];
		held = false;
		top = (top + direction + count) % count;
		onTop(top);
		if (reduced()) {
			settle(true);
			return;
		}
		leaving.add(index);
		card.zIndex.set(count + 1);
		settle();
		const edge = width() + EXIT_GAP;
		stop(card.x);
		running.set(
			card.x,
			animate(card.x, side * (edge + 30), {
				type: "spring",
				stiffness: 210,
				damping: 27,
				velocity: side * Math.max(FLICK, Math.abs(velocity)),
				onUpdate: (x) => {
					if (Math.abs(x) >= edge) tuck(index);
				},
				onComplete: () => tuck(index),
			}),
		);
	};

	settle(true);
	return {
		cards,
		/** 按住最上面一张，返回它此刻的横向位置；还在动时就地接住。 */
		grab() {
			held = true;
			leaving.delete(top);
			const { x, rotate } = cards[top];
			stop(x);
			stop(rotate);
			return x.get();
		},
		drag(x: number) {
			if (!held) return;
			jump(cards[top].x, x);
			jump(cards[top].rotate, Math.min(3, Math.max(-3, x * 0.012)));
			follow();
		},
		/** 松手；推得够远或够快就翻过去，否则弹回。`velocity` 为像素每秒。 */
		release(velocity: number) {
			if (!held) return;
			const x = cards[top].x.get();
			const side = x < 0 ? -1 : 1;
			const along = Math.sign(velocity) === side;
			const far = Math.abs(x) > width() * FAR && (velocity === 0 || along);
			if (far || (Math.abs(velocity) > FLICK && along && Math.abs(x) > 12)) {
				leave(side, velocity);
				return;
			}
			held = false;
			settle();
		},
		/** 翻到下一张（1）或上一张（-1）。 */
		turn(step: Direction) {
			if (held) return;
			direction = step;
			leaving.delete(top);
			settle(true);
			if (!reduced()) {
				spring(cards[top].rotate, -step * 2.4, { stiffness: 200, damping: 26 });
			}
			leave(step > 0 ? -1 : 1, 700);
		},
		dispose() {
			for (const animation of running.values()) animation.stop();
			running.clear();
		},
	};
}

import { springStop, springTo } from "@shared/lib/spring";

/** 指得到的范围比气泡大一圈，像素。 */
const REACH = 12;
/** 气泡从湖底升起的速度，像素每秒。 */
const SPEED = 13;
const EDGE = 34;
/** 破掉以后隔这么远才从底下重新冒出来。 */
const REBIRTH = 30;

export interface Pond {
	width: number;
	/** 水面在哪。 */
	surface: number;
	/** 气泡从这里冒出来。 */
	bottom: number;
	narrow: boolean;
}

/** 一个气泡是一篇文章，从湖底慢慢升到水面。 */
export interface Bubble {
	id: string;
	x: number;
	y: number;
	/** 眼下的半径，刚冒出来和快到水面时小一些。 */
	radius: number;
	/** 被指着，几成。 */
	swell: number;
}

interface Floating extends Bubble {
	size: number;
	column: number;
	pace: number;
	phase: number;
	age: number;
	/** 停下来几成。 */
	hold: number;
	paint: () => void;
}

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const ease = (t: number) => {
	const x = clamp(t);
	return x * x * (3 - 2 * x);
};
/** 每个序号固定的一个 0 到 1 的数，刷新后气泡还在差不多的地方。 */
export const scatter = (seed: number) => {
	const value = Math.sin(seed * 127.1) * 43758.5453;
	return value - Math.floor(value);
};

/** 一池气泡的位置。`onPop` 在气泡升到水面破掉时调用，参数是横坐标。 */
export function createBubbles(ids: readonly string[], onPop: (x: number) => void) {
	const bubbles: Floating[] = ids.map((id, index) => {
		const size = scatter((index + 1) * 3.7);
		return {
			id,
			x: 0,
			y: 0,
			radius: 0,
			swell: 0,
			size: 17 + 21 * size * size,
			column: ((index + 1) * 0.7549) % 1,
			pace: 0.7 + 0.6 * scatter((index + 1) * 1.9),
			phase: ((index + 1) * 0.5698) % 1,
			age: -1,
			hold: 0,
			paint: () => {},
		};
	});

	return {
		bubbles: bubbles as readonly Bubble[],
		move(elapsed: number, { width, surface, bottom, narrow }: Pond) {
			const depth = bottom - surface - 6;
			const across = width - EDGE * 2;
			if (depth <= 0) return;
			for (const bubble of bubbles) {
				const speed = SPEED * bubble.pace;
				if (bubble.age < 0) bubble.age = (bubble.phase * depth) / speed;
				bubble.age += elapsed * (1 - clamp(bubble.hold));
				let risen = bubble.age * speed;
				if (risen > depth + REBIRTH) {
					onPop(EDGE + bubble.column * across);
					bubble.age = 0;
					bubble.column = scatter(bubble.column * 91.7 + 3);
					risen = 0;
				}
				const leaving = clamp((depth - risen) / 26);
				bubble.radius =
					bubble.size *
					(narrow ? 0.8 : 1) *
					(0.35 + 0.65 * ease(risen / 60)) *
					leaving *
					(1 + 0.42 * bubble.swell);
				bubble.x =
					EDGE +
					bubble.column * across +
					Math.sin(bubble.age * 0.55 + bubble.phase * 9) * (narrow ? 8 : 16) +
					Math.sin(bubble.age * 1.3 + bubble.phase * 20) * 3;
				bubble.y = bottom - risen;
			}
		},
		/** 水面以下离这一点最近、够得着的气泡。 */
		at(x: number, y: number, surface: number): Bubble | null {
			let nearest: Bubble | null = null;
			let least = REACH;
			for (const bubble of bubbles) {
				const distance = Math.hypot(bubble.x - x, bubble.y - y) - bubble.radius;
				if (distance < least && bubble.y > surface + 8 && bubble.radius > 1) {
					least = distance;
					nearest = bubble;
				}
			}
			return nearest;
		},
		/** 指着的停下来、鼓起来，别的接着往上升。 */
		point(id: string | null) {
			for (const bubble of bubbles) {
				const on = bubble.id === id;
				if (!on && bubble.hold === 0 && bubble.swell === 0) continue;
				springTo(
					bubble,
					"hold",
					on ? 1 : 0,
					on ? { stiffness: 260, damping: 32 } : { stiffness: 120, damping: 22 },
				);
				springTo(bubble, "swell", on ? 1 : 0, {
					stiffness: 260,
					damping: on ? 14 : 18,
				});
			}
		},
		dispose() {
			for (const bubble of bubbles) springStop(bubble);
		},
	};
}

export type Bubbles = ReturnType<typeof createBubbles>;

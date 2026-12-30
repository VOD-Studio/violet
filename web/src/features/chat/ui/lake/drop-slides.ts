import { MAX_SLIDES } from "./scene-shaders";

/** 背景里挂不住、往下滑的几颗水珠：什么时候出现、时快时慢地滑到哪里。 */

/** 水痕多久重新凝满，秒；水珠滑出画面后，水痕还要留这么久。 */
const REFILL = 17;
/** 平均速度，像素每秒。着色器用它推算水痕上每一处是多久前擦过的。 */
const SPEED = 70;
const IMAGE = { width: 1920, height: 1200 };

interface Slide {
	x: number;
	y: number;
	from: number;
	radius: number;
	phase: number;
	age: number;
	velocity: number;
	target: number;
	/** 还有多久换一次快慢。 */
	hold: number;
}

export interface DropSlides {
	/** 往前走 `seconds` 秒。 */
	advance: (seconds: number, size: { width: number; height: number }) => void;
	/** 画面里还有水珠在滑。 */
	sliding: (height: number) => boolean;
	/** 着色器要的数，空位全为 0。 */
	uniforms: () => { beads: Float32Array; trails: Float32Array };
}

const smooth = (value: number) => {
	const t = Math.min(1, Math.max(0, value));
	return t * t * (3 - 2 * t);
};

/** @param random - 取 0 到 1 的随机数，测试时可换成固定的 */
export function createDropSlides(random: () => number = Math.random): DropSlides {
	let slides: Slide[] = [];
	let next = 1.4;

	const spawn = ({ width, height }: { width: number; height: number }): Slide => {
		const across = random();
		const y = height * (0.04 + 0.4 * random());
		const scale = Math.max(width / IMAGE.width, height / IMAGE.height);
		return {
			// 宽屏左边是会话列表，水珠多落在右边
			x: width * (width < 768 ? 0.12 + 0.8 * across : 0.34 + 0.63 * Math.sqrt(across)),
			y,
			from: y,
			radius: (15 + 13 * random()) * Math.max(0.72, scale),
			phase: random() * 6.3,
			age: 0,
			velocity: 0,
			target: 0,
			hold: 2.2,
		};
	};

	const move = (slide: Slide, seconds: number, height: number) => {
		slide.age += seconds;
		slide.hold -= seconds;
		if (slide.hold < 0) {
			const pace = random();
			const pausing = pace < 0.28;
			slide.target = pausing ? 6 : 70 + 120 * pace;
			slide.hold = pausing ? 0.35 + random() * 0.7 : 0.5 + random() * 1.1;
		}
		const response = slide.target > slide.velocity ? 2.2 : 5;
		slide.velocity += (slide.target - slide.velocity) * Math.min(1, seconds * response);
		slide.y += slide.velocity * seconds;
		// 出了画面就匀速走，水痕按时凝满
		if (slide.y - slide.radius > height) {
			slide.velocity = 110;
			slide.target = 110;
		}
	};

	return {
		advance(seconds, size) {
			next -= seconds;
			if (next < 0 && slides.length < MAX_SLIDES) {
				slides.push(spawn(size));
				next = 5 + random() * 6;
			}
			for (const slide of slides) move(slide, seconds, size.height);
			slides = slides.filter(({ y }) => y - size.height < REFILL * (SPEED + 4));
		},
		sliding: (height) => slides.some(({ y, radius }) => y - radius < height),
		uniforms() {
			const beads = new Float32Array(MAX_SLIDES * 4);
			const trails = new Float32Array(MAX_SLIDES * 4);
			for (const [index, slide] of slides.entries()) {
				const radius = slide.radius * smooth(slide.age / 1.8);
				beads.set([slide.x, slide.y, radius, slide.from], index * 4);
				trails.set(
					[slide.phase, SPEED, Math.min(1, slide.velocity / 160), REFILL],
					index * 4,
				);
			}
			return { beads, trails };
		},
	};
}

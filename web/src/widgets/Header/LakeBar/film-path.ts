/** 从屏幕上沿挂下来的一层薄水，下面可以鼓出一块。单位都是像素。 */
export interface Film {
	width: number;
	/** 薄水的高度，也就是顶栏的高度。 */
	height: number;
	narrow: boolean;
	/** 鼓出来的一块：左边、宽、垂下多少。不到半个像素时只有薄水。 */
	bulge: { x: number; width: number; depth: number };
	/** 鼓满时垂下多少，用来定底边的弧度。 */
	full: number;
}

/** 顶边在视口外这么远，弹簧过冲时不会露出来。 */
const ABOVE = 90;
const SIDE = 20;
const CORNER = 30;
const FILLET = 22;
/** 鼓出一半时底边最多往下弯这么多，鼓满后变平。 */
const BOW = 22;

const round = (value: number) => Math.round(value * 10) / 10;

export function filmPath({ width, height, narrow, bulge, full }: Film): string {
	const depth = Math.max(0, bulge.depth);
	const wave = (x: number) =>
		round(height + 2.1 * Math.sin(x * 0.0061 + 1.2) + 1.2 * Math.sin(x * 0.0173));
	/** 沿着薄水的下沿从右画到左。 */
	const hem = (from: number, to: number) => {
		let line = "";
		for (let x = Math.floor(from / 20) * 20; x > to; x -= 20) line += `L${x} ${wave(x)}`;
		return `${line}L${round(to)} ${wave(to)}`;
	};
	const right = width + SIDE;
	if (depth < 0.6) return `M${-SIDE} ${-ABOVE}H${right}V${wave(right)}${hem(right, -SIDE)}Z`;

	const corner = Math.min(CORNER, depth * 0.5);
	const fillet = Math.min(FILLET, depth * 0.45);
	const bottom = round(height + depth);
	const bow = round(
		height + depth + BOW * Math.sin(Math.PI * Math.min(1, depth / Math.max(1, full))),
	);
	/** 鼓出来那一块的两个下角和底边。 */
	const belly = (near: number, far: number) =>
		[
			`V${round(bottom - corner)}`,
			`C${round(near)} ${round(bottom - corner * 0.42)} ${round(near - corner * 0.42)} ${bottom} ${round(near - corner)} ${bottom}`,
			`Q${round((near + far) / 2)} ${bow} ${round(far + corner)} ${bottom}`,
			`C${round(far + corner * 0.42)} ${bottom} ${round(far)} ${round(bottom - corner * 0.42)} ${round(far)} ${round(bottom - corner)}`,
		].join("");
	if (narrow) return `M0 ${-ABOVE}H${width}${belly(width, 0)}Z`;

	const start = bulge.x;
	const end = bulge.x + bulge.width;
	const after = wave(end + fillet);
	const before = wave(start - fillet);
	return [
		`M${-SIDE} ${-ABOVE}H${right}V${wave(right)}`,
		hem(right, end + fillet),
		`C${round(end + fillet * 0.4)} ${after} ${round(end)} ${round(after + fillet * 0.4)} ${round(end)} ${round(after + fillet)}`,
		belly(end, start),
		`V${round(before + fillet)}`,
		`C${round(start)} ${round(before + fillet * 0.4)} ${round(start - fillet * 0.4)} ${before} ${round(start - fillet)} ${before}`,
		hem(start - fillet, -SIDE),
		"Z",
	].join("");
}

/** 薄水下沿断断续续的几道粼光。 */
export function glintPath(width: number, height: number): string {
	const scatter = (seed: number) => {
		const value = Math.sin(seed * 127.1 + 11.7) * 43758.5453;
		return value - Math.floor(value);
	};
	let path = "";
	for (let index = 0, x = 30; x < width; index++) {
		const length = 60 + scatter(index) * 170;
		const y = height - 4 - scatter(index + 9) * 6;
		const thick = 0.8 + scatter(index + 5) * 0.8;
		path += `M${round(x)} ${round(y)}Q${round(x + length * 0.45)} ${round(y - thick * 2)} ${round(x + length)} ${round(y - 1)}Q${round(x + length * 0.5)} ${round(y + thick * 1.4)} ${round(x)} ${round(y)}Z`;
		x += length + 110 + scatter(index + 3) * 280;
	}
	return path;
}

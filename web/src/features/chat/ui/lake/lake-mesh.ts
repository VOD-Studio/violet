/** 湖面的顶点，每个顶点四个数，含义见 `lake-shaders.ts`。只在尺寸变化时重排。 */
export interface Mesh {
	vertices: Float32Array;
	indices: Uint16Array;
}

/** 三层水色：上沿在湖面高度上的比例，和深浅。 */
const BANDS = [
	[0.42, 0.16],
	[0.64, 0.22],
	[0.84, 0.3],
] as const;
const BAND_STEP = 20;
/** 水线之间平均隔多少像素。 */
const LINE_GAP = 21;
/** 16 位索引最多能指到的顶点数。 */
const MAX_VERTICES = 65_536;

/** 固定的随机数，每次打开水线都在同一个位置。 */
function noise(seed: number) {
	const value = Math.sin(seed * 127.1 + 11.7) * 43_758.5453;
	return value - Math.floor(value);
}

export function bandMesh(width: number): Mesh {
	const columns = Math.ceil((width + BAND_STEP) / BAND_STEP) + 1;
	const vertices: number[] = [];
	const indices: number[] = [];
	for (const [band, [height, alpha]] of BANDS.entries()) {
		for (let column = 0; column < columns; column++) {
			const first = (band * columns + column) * 3;
			for (const row of [0, 1, 2]) vertices.push(column * BAND_STEP, height, row, alpha);
			if (column === columns - 1) continue;
			for (const at of [first, first + 1]) {
				indices.push(at, at + 1, at + 3, at + 1, at + 4, at + 3);
			}
		}
	}
	return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

export function lineMesh(width: number, height: number): Mesh {
	const lines = Math.ceil((height + 50) / LINE_GAP);
	// 特别大的屏幕上列排疏一点，顶点总数才不会超出索引
	const maxColumns = Math.floor(MAX_VERTICES / (lines * 2));
	const step = Math.max(11, width / 200, (width + 14) / (maxColumns - 2));
	const columns = Math.ceil((width + 14) / step) + 1;
	const vertices: number[] = [];
	const indices: number[] = [];
	for (let line = 0; line < lines; line++) {
		const y = -20 + (line + (noise(line) - 0.5) * 0.7) * LINE_GAP;
		const seed = noise(line + 3);
		for (let column = 0; column < columns; column++) {
			const at = (line * columns + column) * 2;
			vertices.push(column * step, y, -1, seed, column * step, y, 1, seed);
			if (column === columns - 1) continue;
			indices.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
		}
	}
	return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

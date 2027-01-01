import { flatten } from "./core/flatten.ts";
import { BatchBuilder } from "./core/ir.ts";
import { channel, createRandom, hashString, type RandomSource } from "./core/rng.ts";
import type {
	DrawContext,
	Drawing,
	DrawnItem,
	DrawOptions,
	InkBatch,
	Scene,
	SceneItem,
	Stroke,
} from "./core/types.ts";
import { solidFill } from "./fill/patterns.ts";

const FILL_SCOPE = /* @__PURE__ */ channel("sketch:scope:fill");
// 描边结束到开始填充之间的停顿，与笔画时间同为弧长单位。
const FILL_PAUSE = 40;

/**
 * 输出超过调用方指定的预算；生成中止，不返回部分结果。
 *
 * @remarks actual 为首次检测到超限时的累计值，不是完整场景所需总量。
 */
export class BudgetExceeded extends Error {
	readonly kind: "vertices" | "strokes";
	readonly actual: number;
	readonly limit: number;

	constructor(kind: "vertices" | "strokes", actual: number, limit: number) {
		super(
			`Too many ${kind === "vertices" ? "output vertices" : "strokes"}: ${actual} > ${limit}. Raise the limit or simplify the scene; detail is never reduced automatically.`,
		);
		this.name = "BudgetExceeded";
		this.kind = kind;
		this.actual = actual;
		this.limit = limit;
	}
}

function lastTime(strokes: readonly Stroke[]): number {
	let t = 0;
	for (const stroke of strokes) {
		const p = stroke.points;
		if (p.length) t = Math.max(t, p[p.length - 1]);
	}
	return t;
}

// 笔返回的批次归生成器所有（见 Pen.ink），就地归一化以免再复制一份 spans。
function retime(batch: InkBatch, offset: number, total: number): InkBatch {
	const spans = batch.spans as Float32Array;
	for (let i = 0; i < spans.length; i++) spans[i] = (spans[i] + offset) / total;
	return batch;
}

/**
 * 按场景顺序生成全部图元的笔墨，返回可被多个后端重复渲染的结果。
 *
 * @throws {@link BudgetExceeded} 当输出顶点或笔画数超过预算。
 * @remarks 扩展抛出的异常直接传播，不返回部分场景；颜色只以角色记录，换色无需重新生成。
 *
 * @example
 * ```ts
 * import { draw, rect, styles } from "@violetjs/inkline";
 *
 * const drawing = draw(
 *   { width: 160, height: 100, items: [{ id: "card", path: rect(10, 10, 140, 80, 8), fillRole: "surface" }] },
 *   { style: styles.natural, seed: 35 },
 * );
 * ```
 */
export function draw(scene: Scene, options: DrawOptions): Drawing {
	const started = performance.now();
	const seed = options.seed ?? 1;
	const width = options.width ?? 2;
	const precision = options.precision ?? 0.25;
	const pixelScale = options.pixelScale ?? 1;
	const maxVertices = options.maxVertices ?? 2_000_000;
	const maxStrokes = options.maxStrokes ?? 200_000;
	let vertices = 0;
	let strokeCount = 0;

	const context = (random: RandomSource, w: number, item: SceneItem): DrawContext => ({
		...random,
		width: w,
		precision,
		pixelScale,
		pinEnds: item.pinEnds ?? false,
		fillRole: item.fillRole,
		arrow: item.arrow,
		dashed: item.dashed,
		flatten: (path) => flatten(path, precision),
	});

	const drawItem = (item: SceneItem): DrawnItem => {
		const style = item.style ?? options.style;
		const random = createRandom(seed, hashString(item.id));
		const lineWidth = item.lineWidth ?? width;
		const ctx = context(random, lineWidth, item);
		const skeleton = flatten(item.path, precision);
		const bare =
			style.outline === "unfilled" &&
			item.fillRole &&
			skeleton.contours.some((c) => c.closed);
		const strokeRole = bare
			? "none"
			: (item.strokeRole ?? style.lineRole?.(item.fillRole) ?? "ink");

		const outline = strokeRole === "none" ? [] : style.hand.strokes(skeleton, ctx);
		const outlineEnd = lastTime(outline);

		// 每个批次的 spans 以 offset 平移后再按图元总时长归一化。
		const timed: { batch: InkBatch; offset: number }[] = [];
		let fillStrokes: readonly Stroke[] = [];
		const fillStart = outline.length ? outlineEnd + FILL_PAUSE : 0;
		let fillEnd = fillStart;
		if (item.fillRole && skeleton.contours.some((c) => c.closed)) {
			const fillCtx = context(
				random.scope(FILL_SCOPE),
				lineWidth * (style.fillWeight ?? 0.5),
				item,
			);
			const output = (style.fill ?? solidFill).generate(skeleton, fillCtx, item.path);
			if (output.guides) {
				fillStrokes = (style.fillHand ?? style.hand).strokes(output.guides, fillCtx);
				fillEnd = fillStart + lastTime(fillStrokes);
			}
			const areas = output.areas ?? [];
			if (areas.length) {
				// 区域依次淡入；没有图案笔画时，填充时段取与描边相称的长度。
				const span =
					fillEnd > fillStart ? fillEnd - fillStart : Math.max(outlineEnd * 0.35, 60);
				fillEnd = fillStart + span;
				areas.forEach((area, i) => {
					const t0 = fillStart + (span * i) / areas.length;
					const t1 = fillStart + (span * (i + 1)) / areas.length;
					timed.push({
						batch: new BatchBuilder({
							mode: "fill",
							role: area.role ?? (item.fillRole as string),
							fillRule: area.path.fillRule,
							opacity: area.opacity,
							clip: area.clip === true ? item.path : area.clip || undefined,
						})
							.path(area.path, t0, t1)
							.build(),
						offset: 0,
					});
				});
			}
			for (const batch of (style.fillPen ?? style.pen).ink(
				fillStrokes,
				fillCtx,
				output.guideRole ?? item.fillRole,
			))
				timed.push({ batch: { ...batch, clip: item.path }, offset: fillStart });
		}
		for (const batch of style.pen.ink(outline, ctx, strokeRole))
			timed.push({ batch, offset: 0 });

		const total = Math.max(fillEnd, outlineEnd, 1e-9);
		const batches = timed.map(({ batch, offset }) => retime(batch, offset, total));

		strokeCount += outline.length + fillStrokes.length;
		if (strokeCount > maxStrokes) throw new BudgetExceeded("strokes", strokeCount, maxStrokes);
		for (const batch of batches) vertices += batch.coords.length / 2;
		if (vertices > maxVertices) throw new BudgetExceeded("vertices", vertices, maxVertices);

		return {
			id: item.id,
			batches,
			duration: total,
			transform: item.transform,
			label: item.label,
		};
	};

	const items = scene.items.map(drawItem);
	return {
		width: scene.width,
		height: scene.height,
		items,
		seed,
		budget: { vertices, strokes: strokeCount },
		generateMs: performance.now() - started,
	};
}

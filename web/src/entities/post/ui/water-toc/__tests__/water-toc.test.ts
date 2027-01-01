import type { TocItem } from "@shared/hooks/use-toc";
import { describe, expect, it } from "vitest";
import { outlineOf } from "../outline";
import { readingAt } from "../reading";
import { channelLine, waterLevel } from "../water-line";

const item = (level: TocItem["level"], id: string): TocItem => ({ level, text: id, id });

describe("目录分节", () => {
	it("小标题归到前面的大节，深浅按实际父子关系算", () => {
		const groups = outlineOf([
			item(2, "a"),
			item(4, "b"),
			item(3, "c"),
			item(4, "d"),
			item(2, "e"),
		]);
		expect(groups.map(({ head }) => head.id)).toEqual(["a", "e"]);
		expect(groups[0].children.map(({ id, depth, index }) => [id, depth, index])).toEqual([
			["b", 1, 1],
			["c", 1, 2],
			["d", 2, 3],
		]);
	});

	it("一开头就是小标题时它自己成一节，后面出现的大标题另起一节", () => {
		const groups = outlineOf([item(3, "a"), item(3, "b"), item(2, "c")]);
		expect(groups.map(({ head }) => head.id)).toEqual(["a", "b", "c"]);
	});
});

describe("正在读哪一节", () => {
	const tops = [100, 500, 900];

	it("按标题位置算出第几节和读了几成", () => {
		expect(readingAt(50, tops, 1300, -1)).toEqual({ index: -1, fraction: 0.5 });
		expect(readingAt(300, tops, 1300, 0)).toEqual({ index: 0, fraction: 0.5 });
		expect(readingAt(1300, tops, 1300, 2)).toEqual({ index: 2, fraction: 1 });
	});

	it("刚越过标题又退回一点时不换节，退得多了才换", () => {
		expect(readingAt(490, tops, 1300, 1).index).toBe(1);
		expect(readingAt(470, tops, 1300, 1).index).toBe(0);
	});

	it("读者刚点的那一条按住不放", () => {
		expect(readingAt(480, tops, 1300, 0, 2)).toEqual({ index: 2, fraction: 0 });
	});

	it("还没渲染出来的标题当作没读到", () => {
		const late = [100, Number.POSITIVE_INFINITY];
		expect(readingAt(5000, late, 1300, -1)).toEqual({ index: 0, fraction: 0 });
	});
});

describe("水道", () => {
	it("水位落在标题之间，不超出水道两头", () => {
		const line = channelLine([
			[10, 20],
			[24, 60],
		]);
		expect(waterLevel(line, [20, 60], 0.5)).toBe(40);
		expect(waterLevel(line, [20, 60], -1)).toBe(line[0][1] + 1);
		expect(waterLevel(line, [20, 60], 9)).toBe(line[line.length - 1][1]);
	});
});

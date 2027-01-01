import type { Post } from "@entities/post/model/types";
import type { ChapterContext, ChapterNav } from "@features/series/model/types";
import { describe, expect, it } from "vitest";
import { nextReads } from "../next-reads";

const post = (slug: string) => ({ slug, title: slug, cover_image: `${slug}.webp` }) as Post;
const nav = (slug: string): ChapterNav => ({
	slug,
	title: slug,
	cover_image: "",
	published_at: "2026-12-01T00:00:00Z",
});
const chapter = (prev: ChapterNav | null, next: ChapterNav | null): ChapterContext => ({
	series: { slug: "book", title: "书" },
	chapter_no: 2,
	total_chapters: 3,
	prev_chapter: prev,
	next_chapter: next,
});
const reads = (...args: Parameters<typeof nextReads>) =>
	nextReads(...args).map(({ slug, label }) => `${label} ${slug}`);

describe("文末接着读", () => {
	it("不在系列里时放最近写的两篇，不含自己", () => {
		expect(reads("a", null, [post("a"), post("b"), post("c"), post("d")])).toEqual([
			"最近写的 b",
			"接着看 c",
		]);
	});

	it("系列中间放前后两章", () => {
		expect(reads("a", chapter(nav("p"), nav("n")), [post("b")])).toEqual([
			"上一章 p",
			"下一章 n",
		]);
	});

	it("第一章和最后一章用最近写的补上缺的那边，不与另一边重复", () => {
		expect(reads("a", chapter(null, nav("n")), [post("n"), post("b")])).toEqual([
			"最近写的 b",
			"下一章 n",
		]);
		expect(reads("a", chapter(nav("p"), null), [post("p"), post("b")])).toEqual([
			"上一章 p",
			"接着看 b",
		]);
	});

	it("凑不够就少放", () => {
		expect(reads("a", null, [post("a")])).toEqual([]);
	});
});

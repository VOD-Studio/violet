import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
	applyResumePrivacyMask,
	createDefaultThemeConfig,
	createEmptyRole,
	evaluateResumePublishChecks,
	parseGitHubRepoSlug,
	RESUME_TEMPLATES,
	resumeBlockKey,
} from "../model/helpers";
import type { ResumeDocument } from "../model/types";
import { ResumeDocumentView, ResumePaper } from "../ui/ResumeDocumentView";
import { type BlockMetrics, packMainSlices, placeSlices } from "../ui/resumePagination";

const SAMPLE_DOC: ResumeDocument = {
	schema_version: 1,
	basics: {
		name: "张三",
		english_name: "Zhang San",
		headline: "全栈工程师",
		email: "zhangsan@example.com",
		phone: "13800001111",
		wechat: "zhangsan_dev",
		location: "上海",
		website: "https://example.com",
		links: [{ id: "l1", label: "GitHub", url: "https://github.com/zhangsan" }],
		personal_info: [{ id: "pi-1", label: "籍贯", value: "浙江绍兴" }],
		intent: {
			role: "后端工程师",
			city: "上海",
			salary: "40-50k",
			availability: "一个月内",
		},
		summary_md: "专注 **Go** 与 `TypeScript`，禁用 [恶意链接](javascript:alert(1))。",
	},
	sections: [
		{
			id: "sec-exp",
			type: "experience",
			title: "工作经历",
			visible: true,
			items: [
				{
					id: "exp-1",
					visible: true,
					title: "示例科技",
					public_alias: "某头部科技公司",
					org_note: "互联网 · 500 人",
					subtitle: "高级工程师",
					start_date: "2023-01",
					is_current: true,
					description_md: "",
					roles: [
						{
							id: "r1",
							title: "高级工程师",
							department: "基础架构组",
							start_date: "2023-01",
							is_current: true,
							bullets: [
								{ id: "b1", kind: "res", text: "响应耗时降低 **40%**" },
								{ id: "b2h", kind: "hard", text: "高并发写入冲突" },
								{ id: "b2s", kind: "sol", text: "引入乐观锁与分片" },
							],
							tags: ["Go", "React"],
						},
					],
					tags: ["Go", "React"],
				},
				{
					id: "exp-hidden",
					visible: false,
					title: "已隐藏经历",
					subtitle: "",
					description_md: "",
					tags: [],
				},
			],
		},
	],
};

describe("entities/resume", () => {
	it("exposes all seven templates", () => {
		expect(RESUME_TEMPLATES).toHaveLength(7);
		expect(RESUME_TEMPLATES.map((t) => t.id)).toEqual(
			expect.arrayContaining([
				"classic-mono",
				"editorial-split",
				"compact-ats",
				"airy-grid",
				"timeline",
				"soft-band",
				"serif-center",
			]),
		);
	});

	it("parses GitHub repository URLs and owner/repo slugs", () => {
		expect(parseGitHubRepoSlug("VOD-Studio/violet")).toBe("VOD-Studio/violet");
		expect(parseGitHubRepoSlug("https://github.com/VOD-Studio/violet.git")).toBe(
			"VOD-Studio/violet",
		);
		expect(parseGitHubRepoSlug("https://github.com/VOD-Studio/violet/tree/main")).toBe(
			"VOD-Studio/violet",
		);
		expect(parseGitHubRepoSlug("https://gitlab.com/a/b")).toBeNull();
		expect(parseGitHubRepoSlug("")).toBeNull();
	});

	it("applies extended privacy mask including wechat, salary, personal info, alias, and paired bullets", () => {
		const masked = applyResumePrivacyMask(SAMPLE_DOC, {
			hide_phone: true,
			hide_wechat: true,
			hide_email: false,
			hide_location: true,
			hide_avatar: true,
			hide_salary: true,
			show_personal_info: false,
			alias_org: true,
			hidden_section_ids: [],
			hidden_bullet_ids: ["b2h"],
		});
		expect(masked.basics.phone).toBe("");
		expect(masked.basics.wechat).toBe("");
		expect(masked.basics.email).toBe("zhangsan@example.com");
		expect(masked.basics.location).toBe("");
		expect(masked.basics.personal_info).toEqual([]);
		expect(masked.basics.intent?.salary).toBe("");
		expect(masked.basics.intent?.role).toBe("后端工程师");
		expect(masked.sections[0]?.items).toHaveLength(1);
		expect(masked.sections[0]?.items[0]?.title).toBe("某头部科技公司");
		expect(masked.sections[0]?.items[0]?.org_note).toBe("");
		expect(masked.sections[0]?.items[0]?.roles?.[0]?.bullets).toHaveLength(1);
		expect(masked.sections[0]?.items[0]?.roles?.[0]?.bullets?.[0]?.id).toBe("b1");
	});

	it("evaluates publish checks accurately", () => {
		expect(evaluateResumePublishChecks(SAMPLE_DOC).canPublish).toBe(true);
		const emptyDoc: ResumeDocument = {
			schema_version: 1,
			basics: {
				name: "",
				headline: "",
				email: "",
				phone: "",
				location: "",
				website: "",
				links: [],
				summary_md: "",
			},
			sections: [],
		};
		expect(evaluateResumePublishChecks(emptyDoc).canPublish).toBe(false);
	});

	it("renders ResumeDocumentView across templates with safe markdown and ignores hidden items", () => {
		render(
			<ResumeDocumentView
				document={SAMPLE_DOC}
				templateId="airy-grid"
				themeConfig={createDefaultThemeConfig()}
				locale="zh-CN"
			/>,
		);
		expect(screen.getByText("张三")).toBeTruthy();
		expect(screen.getByText("示例科技")).toBeTruthy();
		expect(screen.queryByText("已隐藏经历")).toBeNull();
		expect(screen.getByText("2023-01 – 至今")).toBeTruthy();
		expect(screen.getByText("难点")).toBeTruthy();
		expect(screen.getByText("方案")).toBeTruthy();
		expect(screen.queryByRole("link", { name: "恶意链接" })).toBeNull();
		expect(screen.getByText(/恶意链接/)).toBeTruthy();
	});

	it("keeps nested roles and subprojects distinct even when imported IDs contain separators", () => {
		const sections = ["work", "work/a"].map((id, i) => ({
			id,
			type: "experience" as const,
			title: `经历 ${i}`,
			visible: true,
			items: [
				{
					id: i === 0 ? "a/b" : "b",
					title: `单位 ${i}`,
					visible: true,
					subtitle: "",
					description_md: "",
					tags: [],
					roles: [
						{
							id: "head",
							title: `职位 ${i}`,
							sub_projects: [{ id: "sum", title: `子项目 ${i}` }],
						},
					],
				},
			],
		}));
		render(
			<ResumePaper
				document={{ ...SAMPLE_DOC, sections }}
				themeConfig={createDefaultThemeConfig()}
			/>,
		);
		for (const text of ["职位 0", "职位 1", "子项目 0", "子项目 1"]) {
			expect(screen.getByText(text, { exact: true })).toBeTruthy();
		}
	});

	it("renders editorial-split sidebar and main column", () => {
		const { container } = render(
			<ResumePaper
				document={SAMPLE_DOC}
				templateId="editorial-split"
				themeConfig={createDefaultThemeConfig()}
			/>,
		);
		expect(container.querySelector(".rp-t-e")).toBeTruthy();
		expect(container.querySelector(".rp-side")).toBeTruthy();
		expect(container.querySelector(".rp-main")).toBeTruthy();
	});

	it("splits a long project across pages instead of leaving half a page blank", () => {
		const metrics: Record<string, BlockMetrics> = {
			head: {
				totalHeight: 500,
				headHeight: 500,
				contHeadHeight: 500,
				tailHeight: 0,
				bulletHeights: [],
			},
			"proj-long": {
				totalHeight: 670,
				headHeight: 70,
				contHeadHeight: 50,
				tailHeight: 30,
				bulletHeights: [60, 60, 60, 60, 60, 60, 60, 60, 90], // sum = 570
			},
		};
		const { pages } = packMainSlices(["head", "proj-long"], metrics, 1000, 960);
		expect(pages).toHaveLength(2);
		expect(pages[0]).toEqual([
			{ id: "head" },
			{
				id: "proj-long",
				bulletStart: 0,
				bulletEnd: 7,
				isFirstSlice: true,
				isLastSlice: false,
			},
		]);
		expect(pages[1]).toEqual([
			{
				id: "proj-long",
				bulletStart: 7,
				bulletEnd: 9,
				isFirstSlice: false,
				isLastSlice: true,
			},
		]);
	});

	it("avoids orphan header and orphan tail, keeps hard+sol paired, and spans 3+ pages when needed", () => {
		// 1. 剩余空间放不下 head + 第一条要点 -> 整块顺延到第 2 页且不拆分
		const orphanHeader = packMainSlices(
			["prev", "proj-a"],
			{
				prev: {
					totalHeight: 900,
					headHeight: 900,
					contHeadHeight: 900,
					tailHeight: 0,
					bulletHeights: [],
				},
				"proj-a": {
					totalHeight: 260,
					headHeight: 70,
					contHeadHeight: 50,
					tailHeight: 20,
					bulletHeights: [60, 60, 50],
				},
			},
			1000,
			960,
		);
		expect(orphanHeader.pages).toEqual([[{ id: "prev" }], [{ id: "proj-a" }]]);

		// 2. 所有要点恰好放得下，但尾部 tags 放不下 -> 将最后一条要点带入下一页陪尾部
		const orphanTail = packMainSlices(
			["prev", "proj-b"],
			{
				prev: {
					totalHeight: 700,
					headHeight: 700,
					contHeadHeight: 700,
					tailHeight: 0,
					bulletHeights: [],
				},
				"proj-b": {
					totalHeight: 330,
					headHeight: 60,
					contHeadHeight: 40,
					tailHeight: 30,
					bulletHeights: [80, 80, 80], // 700 + 60 + 240 = 1000 <= 1000, 但 +30 超页
				},
			},
			1000,
			960,
		);
		expect(orphanTail.pages).toEqual([
			[
				{ id: "prev" },
				{
					id: "proj-b",
					bulletStart: 0,
					bulletEnd: 2,
					isFirstSlice: true,
					isLastSlice: false,
				},
			],
			[
				{
					id: "proj-b",
					bulletStart: 2,
					bulletEnd: 3,
					isFirstSlice: false,
					isLastSlice: true,
				},
			],
		]);

		// 3. hard + sol 成对保持同页
		const paired = packMainSlices(
			["prev", "proj-c"],
			{
				prev: {
					totalHeight: 760,
					headHeight: 760,
					contHeadHeight: 760,
					tailHeight: 0,
					bulletHeights: [],
				},
				"proj-c": {
					totalHeight: 340,
					headHeight: 60,
					contHeadHeight: 40,
					tailHeight: 20,
					bulletHeights: [80, 70, 60, 50], // 0(80) 放得下; 1(hard,70)+2(sol,60)=130 放不下，应整对去下一页
					pairedHardIndices: new Set([1]),
				},
			},
			1000,
			960,
		);
		expect(paired.pages[0]?.[1]).toMatchObject({ bulletStart: 0, bulletEnd: 1 });
		expect(paired.pages[1]?.[0]).toMatchObject({ bulletStart: 1, bulletEnd: 4 });

		// 4. 超出两页的超长项目可自然跨越 3 页
		const threePages = packMainSlices(
			["mega"],
			{
				mega: {
					totalHeight: 2300,
					headHeight: 100,
					contHeadHeight: 60,
					tailHeight: 40,
					bulletHeights: Array.from({ length: 10 }, () => 216),
				},
			},
			1000,
			960,
		);
		expect(threePages.pages).toHaveLength(3);
		expect(threePages.pages[0]?.[0]).toMatchObject({
			bulletStart: 0,
			bulletEnd: 4,
			isFirstSlice: true,
			isLastSlice: false,
		});
		expect(threePages.pages[1]?.[0]).toMatchObject({
			bulletStart: 4,
			bulletEnd: 8,
			isFirstSlice: false,
			isLastSlice: false,
		});
		expect(threePages.pages[2]?.[0]).toMatchObject({
			bulletStart: 8,
			bulletEnd: 10,
			isFirstSlice: false,
			isLastSlice: true,
		});
	});

	it("reconciles stale sliced plans cleanly when bullets change before re-measurement", () => {
		const stale = [
			[
				{ id: "head" },
				{ id: "p1", bulletStart: 0, bulletEnd: 3, isFirstSlice: true, isLastSlice: false },
			],
			[{ id: "p1", bulletStart: 3, bulletEnd: 6, isFirstSlice: false, isLastSlice: true }],
		];
		// 原 6 条要点删成 5 条后，placeSlices 应将 p1 收拢为完整块而非越界切片
		const reconciled = placeSlices(["head", "p1", "p2"], stale, { head: 0, p1: 5, p2: 2 });
		expect(reconciled).toEqual([[{ id: "head" }, { id: "p1" }], [{ id: "p2" }]]);
	});

	it("renders continuation headers and preserves onPickBlock when a project splits in ResumePaper", () => {
		const longProjDoc: ResumeDocument = {
			...SAMPLE_DOC,
			sections: [
				{
					id: "sec-proj",
					type: "projects",
					title: "项目经历",
					visible: true,
					items: [
						{
							id: "p-big",
							visible: true,
							title: "大型投放平台",
							subtitle: "",
							start_date: "2026.05",
							end_date: "2026.12",
							description_md: "",
							bullets: Array.from({ length: 8 }, (_, i) => ({
								id: `b-${i}`,
								kind: i === 0 ? ("bg" as const) : ("do" as const),
								text: `要点内容 ${i + 1}`,
							})),
							tags: ["React 18", "TypeScript"],
						},
					],
				},
			],
		};

		const origOffsetHeight = Object.getOwnPropertyDescriptor(
			HTMLElement.prototype,
			"offsetHeight",
		);
		Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
			configurable: true,
			get() {
				const el = this as HTMLElement;
				if (el.hasAttribute("data-ref")) return 1000;
				const part = el.getAttribute("data-part");
				if (part === "tail") return 28;
				if (part === "ih") return 24;
				if (part === "lab") return el.textContent ? 26 : 0;
				if (part === "bullets") {
					return el.querySelectorAll("[data-bid]").length * 95;
				}
				if (el.hasAttribute("data-bid")) return 95;
				const bid = el.getAttribute("data-b");
				if (bid === "head") return 340;
				if (bid === "intent") return 70;
				if (bid === "sum") return 180;
				if (bid === resumeBlockKey("sec-proj", "p-big")) {
					const ul = el.querySelector<HTMLElement>('[data-part="bullets"]');
					const tail = el.querySelector<HTMLElement>('[data-part="tail"]');
					const isCont = el.getAttribute("data-slice-cont") === "1";
					return (isCont ? 54 : 74) + (ul?.offsetHeight ?? 0) + (tail?.offsetHeight ?? 0);
				}
				return 0;
			},
		});

		try {
			const onPick = vi.fn();
			const { container } = render(
				<ResumePaper
					document={longProjDoc}
					templateId="timeline"
					themeConfig={createDefaultThemeConfig()}
					onPickBlock={onPick}
				/>,
			);
			const pages = container.querySelectorAll(".rp-pg");
			expect(pages).toHaveLength(2);
			// 第 1 页和第 2 页均包含该项目的切片
			const blockId = resumeBlockKey("sec-proj", "p-big");
			const projSlices = Array.from(
				container.querySelectorAll<HTMLElement>("[data-b]"),
			).filter((el) => el.getAttribute("data-b") === blockId);
			expect(projSlices).toHaveLength(2);
			expect(pages[0]?.textContent).toContain("要点内容 1");
			expect(pages[0]?.textContent).toContain("React 18");
			expect(pages[0]?.textContent).toContain("TypeScript");
			expect(pages[1]?.textContent).toContain("项目经历（续）");
			expect(pages[1]?.textContent).toContain("大型投放平台（续）");
			expect(pages[1]?.textContent).toContain("要点内容 8");
			expect(pages[1]?.textContent).not.toContain("React 18");
			// 背景段落具备独立 rp-bg 样式及分组间隔 rp-grp-end
			const bgLi = pages[0]?.querySelector<HTMLElement>('[data-bid="b-0"]');
			expect(bgLi?.classList.contains("rp-bg")).toBe(true);
			expect(bgLi?.classList.contains("rp-grp-end")).toBe(true);
			// 点击续片依然精确选中原项目
			if (projSlices[1]) fireEvent.click(projSlices[1]);
			expect(onPick).toHaveBeenCalledWith("sec-proj", blockId);
		} finally {
			if (origOffsetHeight) {
				Object.defineProperty(HTMLElement.prototype, "offsetHeight", origOffsetHeight);
			}
		}
	});

	it("renders descriptive skills as prose bullets, places single project link inline in header, and defaults role employment_type to empty", () => {
		expect(createEmptyRole().employment_type).toBe("");

		const doc: ResumeDocument = {
			...SAMPLE_DOC,
			sections: [
				{
					id: "sec-skills",
					type: "skills",
					title: "专业技能",
					visible: true,
					items: [
						{
							id: "sk-1",
							visible: true,
							title: "前端基础",
							subtitle: "",
							description_md: "熟练掌握 **TypeScript** 与 `React 18`。",
							tags: ["TypeScript", "React 18"],
						},
					],
				},
				{
					id: "sec-proj",
					type: "projects",
					title: "项目经历",
					visible: true,
					items: [
						{
							id: "p-1",
							visible: true,
							title: "云汇展平台",
							subtitle: "",
							start_date: "2024.05",
							end_date: "2026.04",
							description_md: "",
							url: "https://www.aiyunhuizhan.com/",
							links: [
								{
									id: "l-live",
									kind: "live",
									label: "线上访问",
									url: "https://www.aiyunhuizhan.com/",
								},
							],
							bullets: [{ id: "pb-1", kind: "do", text: "负责核心模块开发" }],
							tags: ["React", "Three.js"],
						},
					],
				},
			],
		};

		const { container } = render(
			<ResumePaper
				document={doc}
				templateId="timeline"
				themeConfig={createDefaultThemeConfig()}
			/>,
		);
		// 描述型技能走要点列表，展示完整描述而非仅 tags
		const skillList = container.querySelector(".rp-sk-ul");
		expect(skillList).toBeTruthy();
		expect(skillList?.textContent).toContain("前端基础：");
		expect(skillList?.textContent).toContain("熟练掌握 TypeScript 与 React 18。");

		// 单项目链接内联在标题行 .rp-ih 内，精简显示域名且无冗余「线上访问」前缀
		const header = container.querySelector('[data-part="ih"]');
		const link = header?.querySelector("a.rp-link-chip");
		expect(link?.textContent).toBe("aiyunhuizhan.com");
		expect(container.querySelector(".rp-lk")).toBeNull();
	});
});

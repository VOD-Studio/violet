import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	applyResumePrivacyMask,
	createDefaultThemeConfig,
	evaluateResumePublishChecks,
	parseGitHubRepoSlug,
	RESUME_TEMPLATES,
} from "../model/helpers";
import type { ResumeDocument } from "../model/types";
import { ResumeDocumentView, ResumePaper } from "../ui/ResumeDocumentView";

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
});

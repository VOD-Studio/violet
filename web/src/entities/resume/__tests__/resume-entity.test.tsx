import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	applyResumePrivacyMask,
	createDefaultThemeConfig,
	parseGitHubRepoSlug,
} from "../model/helpers";
import type { ResumeDocument } from "../model/types";
import { ResumeDocumentView } from "../ui/ResumeDocumentView";

const SAMPLE_DOC: ResumeDocument = {
	schema_version: 1,
	basics: {
		name: "张三",
		headline: "全栈工程师",
		email: "zhangsan@example.com",
		phone: "13800001111",
		location: "上海",
		website: "https://example.com",
		links: [{ id: "l1", label: "GitHub", url: "https://github.com/zhangsan" }],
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
					subtitle: "高级工程师",
					start_date: "2023-01",
					is_current: true,
					description_md: "- 主导核心服务重构\n- 响应耗时降低 **40%**",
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

	it("applies privacy mask and hides invisible items", () => {
		const masked = applyResumePrivacyMask(SAMPLE_DOC, {
			hide_phone: true,
			hide_email: false,
			hide_location: true,
			hide_avatar: true,
			hidden_section_ids: [],
		});
		expect(masked.basics.phone).toBe("");
		expect(masked.basics.email).toBe("zhangsan@example.com");
		expect(masked.basics.location).toBe("");
		expect(masked.sections[0]?.items).toHaveLength(1);
		expect(masked.sections[0]?.items[0]?.id).toBe("exp-1");
	});

	it("renders ResumeDocumentView with safe markdown and ignores hidden items", () => {
		render(
			<ResumeDocumentView
				document={SAMPLE_DOC}
				themeConfig={createDefaultThemeConfig()}
				locale="zh-CN"
			/>,
		);
		expect(screen.getByText("张三")).toBeTruthy();
		expect(screen.getByText("示例科技")).toBeTruthy();
		expect(screen.queryByText("已隐藏经历")).toBeNull();
		expect(screen.getByText("2023-01 – 至今")).toBeTruthy();
		// 危险 javascript: 协议不得渲染为可点击链接
		expect(screen.queryByRole("link", { name: "恶意链接" })).toBeNull();
		expect(screen.getByText(/恶意链接/)).toBeTruthy();
	});
});

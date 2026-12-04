import { expect, test } from "@playwright/test";
import { loadClient } from "./client";
import { authenticated } from "./support";

const id = "60b46918-7066-4f05-80f0-6ea2ca095700";
const endpoint = `**/api/v1/me/resumes/${id}`;
const url = `/resumes/${id}`;
const item = (id: string, title: string) => ({
	id,
	title,
	subtitle: "",
	description_md: "",
	visible: true,
	tags: [],
});
const detail = {
	id,
	title: "个人简历",
	locale: "zh-CN",
	template_id: "classic-mono",
	theme_config: {
		accent_color: "#2f5d8a",
		font_scale: "normal",
		paper_size: "A4",
		page_margin_mm: 14,
	},
	draft_doc: {
		schema_version: 1,
		basics: {
			name: "林青",
			headline: "",
			email: "",
			phone: "",
			location: "",
			website: "",
			links: [],
			summary_md: "履历摘要",
		},
		sections: [
			{
				id: "work",
				type: "projects",
				title: "个人项目",
				visible: true,
				items: [
					item("entry", "第一栏的独立项目"),
					...Array.from({ length: 24 }, (_, i) => ({
						...item(`filler-${i}`, `其他项目 ${i + 1}`),
						description_md: "设计、实现并维护工具，支持多人合作。",
					})),
				],
			},
			{
				id: "study",
				type: "custom",
				title: "研究记录",
				visible: true,
				items: [item("entry", "第二栏的研究项目")],
			},
		],
	},
	is_published: false,
	has_unpublished_changes: true,
	public_allow_pdf: true,
	version: 3,
};

test("合法的跨区块同名条目分页后分别保留，点击后一个只定位到对应编辑项", async ({
	context,
	page,
	baseURL,
}) => {
	if (baseURL === "http://127.0.0.1:4173") await loadClient(context);
	await authenticated(context, ["resume:self"]);
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.emulateMedia({ reducedMotion: "reduce" });
	await context.route(endpoint, (route) => route.fulfill({ json: { data: detail } }));
	await page.goto(url);
	const paper = page.getByRole("complementary", { name: "A4 实时预览" });
	const first = paper.getByText("第一栏的独立项目", { exact: true });
	const second = paper.getByText("第二栏的研究项目", { exact: true });
	await expect(first).toHaveCount(1);
	await expect(second).toHaveCount(1);
	await expect(paper.getByRole("region", { name: "第 2 页" })).toHaveCount(1);
	await second.click();
	const editor = page.getByRole("article", { name: "简历内容" });
	await expect(editor.locator('input[value="第二栏的研究项目"]')).toBeInViewport();
	await expect(editor.locator('input[value="第一栏的独立项目"]')).not.toBeInViewport();
	await first.click();
	await expect(editor.locator('input[value="第一栏的独立项目"]')).toBeInViewport();
});

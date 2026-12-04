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

test.beforeEach(async ({ context, baseURL }) => {
	if (baseURL === "http://127.0.0.1:4173") await loadClient(context);
	await authenticated(context, ["resume:self"]);
});

test("合法的跨区块同名条目分页后分别保留，点击后一个只定位到对应编辑项", async ({
	context,
	page,
}) => {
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

test("保存期间仍能改稿，回包后用新版本保存最新内容", async ({ context, page }) => {
	let stored = {
		...detail,
		draft_doc: { ...detail.draft_doc, sections: [] as typeof detail.draft_doc.sections },
	};
	const writes: {
		expected_version: number;
		title: string;
		draft_doc: typeof stored.draft_doc;
	}[] = [];
	let releaseFirstResponse: (() => void) | undefined;
	const firstResponse = new Promise<void>((resolve) => {
		releaseFirstResponse = resolve;
	});
	await context.route(endpoint, async (route) => {
		if (route.request().method() === "PUT") {
			const payload = route.request().postDataJSON() as (typeof writes)[number];
			writes.push(payload);
			if (writes.length === 1) await firstResponse;
			if (payload.expected_version !== stored.version) {
				return route.fulfill({ status: 409, json: { message: "版本冲突" } });
			}
			stored = {
				...stored,
				title: payload.title,
				draft_doc: payload.draft_doc,
				version: stored.version + 1,
			};
		}
		await route.fulfill({ json: { data: stored } });
	});
	await page.goto(url);
	const summary = page.getByRole("textbox", { name: "个人简介" });
	const title = page.getByRole("textbox", { name: "简历管理标题" });
	const save = page.getByRole("button", { name: "保存", exact: true });
	await summary.fill("第一次编辑");
	await save.click();
	await expect.poll(() => writes.length).toBe(1);
	expect(writes[0]).toMatchObject({
		expected_version: 3,
		draft_doc: { basics: { summary_md: "第一次编辑" } },
	});
	await summary.fill("请求在途时继续写的段落");
	await title.fill("最新管理标题");
	releaseFirstResponse?.();
	await expect(page.getByRole("status").filter({ hasText: "有未保存修改" })).toBeVisible();
	await expect(summary).toHaveValue("请求在途时继续写的段落");
	await expect(title).toHaveValue("最新管理标题");
	await save.click();
	await expect(page.getByText("已保存 · v5")).toBeVisible();
	expect(writes[1]).toMatchObject({
		expected_version: 4,
		title: "最新管理标题",
		draft_doc: { basics: { summary_md: "请求在途时继续写的段落" } },
	});
	await page.reload();
	await expect(summary).toHaveValue("请求在途时继续写的段落");
	await expect(title).toHaveValue("最新管理标题");
});

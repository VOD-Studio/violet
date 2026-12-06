import { type BrowserContext, expect, test } from "@playwright/test";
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

const projectChoices = [
	{ id: "project-a", title: "城市图册", description: "", tech_stack: [] },
	{ id: "project-b", title: "阅读清单", description: "", tech_stack: [] },
];

function otherSections(count: number) {
	return Array.from({ length: count }, (_, i) => ({
		...detail.draft_doc.sections[1],
		id: `section-${i}`,
		title: `区块 ${i}`,
		items: [],
	}));
}

async function setupProjectImport(
	context: BrowserContext,
	sections: typeof detail.draft_doc.sections,
) {
	const resume = { ...detail, draft_doc: { ...detail.draft_doc, sections } };
	await context.route("**/api/v1/projects?*", (route) =>
		route.fulfill({ json: { data: projectChoices } }),
	);
	await context.route(endpoint, async (route) => {
		if (route.request().method() === "PUT") {
			resume.draft_doc = route.request().postDataJSON().draft_doc;
			resume.version++;
		}
		await route.fulfill({ json: { data: resume } });
	});
	return resume;
}

test("项目导入在 29 项时可改选最后一项，保存后满区块不再接受站内或 GitHub 项目", async ({
	context,
	page,
}) => {
	const existing = Array.from({ length: 29 }, (_, i) => item(`p${i}`, `已录入 ${i}`));
	const resume = await setupProjectImport(context, [
		{ ...detail.draft_doc.sections[0], items: existing },
		...otherSections(15),
	]);
	await page.goto(url);
	const open = page.getByRole("button", { name: "导入项目", exact: true });
	await open.click();
	const dialog = page.getByRole("dialog", { name: "导入项目" });
	const a = dialog.getByRole("checkbox", { name: "城市图册" });
	const b = dialog.getByRole("checkbox", { name: "阅读清单" });
	await expect(dialog.getByText("还可选择 1 个项目")).toBeVisible();
	await a.check();
	await expect(b).toBeDisabled();
	await a.uncheck();
	await b.check();
	await dialog.getByRole("button", { name: "导入 1 个项目" }).click();
	await page.getByRole("button", { name: "保存", exact: true }).click();
	await expect(page.getByText("已保存 · v4")).toBeVisible();
	expect(resume.draft_doc.sections[0].items.map((it) => it.title)).toEqual([
		"阅读清单",
		...existing.map((it) => it.title),
	]);
	await open.click();
	await expect(dialog.getByText("此区块已有 30 个项目，请先移除条目再导入。")).toBeVisible();
	await expect(a).toBeDisabled();
	await expect(dialog.getByRole("button", { name: "导入", exact: true })).toBeDisabled();
	await dialog.getByRole("tab", { name: "GitHub 仓库" }).click();
	await expect(dialog.getByRole("button", { name: "拉取", exact: true })).toBeDisabled();
	await expect(dialog.getByRole("button", { name: "导入到项目区块" })).toBeDisabled();
});

for (const sectionCount of [15, 16]) {
	test(`从斜杠导入项目时遵守现有 ${sectionCount} 个区块的容量`, async ({ context, page }) => {
		const resume = await setupProjectImport(context, otherSections(sectionCount));
		await page.goto(url);
		const slash = page.getByRole("combobox", { name: "斜杠插入区块" });
		// 15/16 个区块时斜杠输入框位于 720px 视口外；先完整滚入视野再输入，
		// 避免 focus 自动滚动期间 PickerPanel 的 IntersectionObserver 误判离屏并收起面板
		await slash.scrollIntoViewIfNeeded();
		await expect(slash).toBeInViewport({ ratio: 1 });
		await slash.fill("导入项目快照");
		// 等待受控过滤与高亮项同步后再按 Enter，避免慢速 runner 上抢跑吞键
		const options = page.getByRole("option");
		await expect(options).toHaveCount(1);
		const importOption = options.filter({ hasText: "导入项目快照" });
		await expect(importOption).toBeVisible();
		const optionId = await importOption.getAttribute("id");
		expect(optionId).toBeTruthy();
		await expect(slash).toHaveAttribute("aria-activedescendant", String(optionId));
		await slash.press("Enter");
		const dialog = page.getByRole("dialog", { name: "导入项目" });
		const project = dialog.getByRole("checkbox", { name: "城市图册" });
		if (sectionCount === 16) {
			await expect(
				dialog.getByText("已有 16 个区块，无法再创建项目区块。请先移除一个区块。"),
			).toBeVisible();
			await expect(project).toBeDisabled();
			await dialog.getByRole("button", { name: "取消" }).click();
			await expect(page.getByText("已保存 · v3")).toBeVisible();
		} else {
			await expect(dialog.getByText("还可选择 30 个项目")).toBeVisible();
			await project.check();
			await dialog.getByRole("button", { name: "导入 1 个项目" }).click();
			await page.getByRole("button", { name: "保存", exact: true }).click();
			await expect(page.getByText("已保存 · v4")).toBeVisible();
			expect(resume.draft_doc.sections).toHaveLength(16);
			expect(resume.draft_doc.sections[15]).toMatchObject({
				type: "projects",
				items: [{ title: "城市图册" }],
			});
		}
	});
}

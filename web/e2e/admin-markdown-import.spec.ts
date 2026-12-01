import { expect, test } from "@playwright/test";
import { loadClient } from "./client";
import { authenticated, openClientPage } from "./support";

test("批量导入逐篇报告，修正封面地址后只提交失败的文件", async ({ context, page }) => {
	await loadClient(context);
	await authenticated(context, ["admin:access", "post:view", "post:create"]);
	const writes: { title: string; cover_image?: string; content_md: string }[] = [];
	const uploads: string[] = [];
	const imageUrl = "/uploads/post/cover.png";
	await context.route("**/api/v1/uploads", (route) => {
		uploads.push(route.request().postDataJSON().purpose);
		return route.fulfill({
			json: { data: { instant: true, file_id: "cover", url: imageUrl } },
		});
	});
	await context.route("**/api/v1/admin/posts/import-markdown/prepare", (route) => {
		const { files } = route.request().postDataJSON() as {
			files: { filename: string; front_matter: string }[];
		};
		return route.fulfill({
			json: {
				data: files.map(({ filename, front_matter }) => ({
					title: filename,
					cover: front_matter.match(/^cover: (.+)$/m)?.[1],
				})),
			},
		});
	});
	await context.route("**/api/v1/admin/posts/import-markdown", (route) => {
		const draft = route.request().postDataJSON();
		writes.push(draft);
		return route.fulfill({
			status: 201,
			json: { data: { id: String(writes.length), title: draft.title, status: "draft" } },
		});
	});
	await openClientPage(page, "/admin/posts");
	const trigger = page.getByRole("button", { name: "导入 Markdown" });
	await trigger.focus();
	await page.keyboard.press("Enter");
	const dialog = page.getByRole("dialog", { name: "导入 Markdown" });
	const input = dialog.getByLabel("选择 Markdown 和图片");
	await input.setInputFiles([
		{
			name: "普通.md",
			mimeType: "text/markdown",
			buffer: Buffer.from("---\ncover: 配图.png\n---\n## 正文\n\n![配图](配图.png)"),
		},
		{
			name: "配图.png",
			mimeType: "image/png",
			buffer: Buffer.from(
				"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
				"base64",
			),
		},
		{
			name: "带封面.md",
			mimeType: "text/markdown",
			buffer: Buffer.from("---\ncover: 缺少.png\n---\n带封面"),
		},
	]);
	await dialog.getByRole("button", { name: "生成草稿" }).click();
	await expect(dialog.getByText(/已生成 1 篇草稿，1 篇未导入/)).toBeVisible();
	await expect(dialog.getByText(/已上传 · 配图\.png/)).toBeVisible();
	await expect(dialog.getByText(/封面 缺少.png 未就绪/)).toBeVisible();
	await expect(dialog.getByRole("link", { name: "编辑草稿：普通.md" })).toHaveAttribute(
		"href",
		"/admin/posts/1",
	);
	await input.setInputFiles({
		name: "带封面.md",
		mimeType: "text/markdown",
		buffer: Buffer.from("---\ncover: https://example.org/new.png\n---\n修复后的文档"),
	});
	await dialog.getByRole("button", { name: "生成草稿" }).click();
	await expect(dialog.getByText(/已生成 2 篇草稿，0 篇未导入/)).toBeVisible();
	expect(writes).toEqual([
		{ title: "普通.md", cover_image: imageUrl, content_md: `## 正文\n\n![配图](${imageUrl})` },
		{
			title: "带封面.md",
			cover_image: "https://example.org/new.png",
			content_md: "修复后的文档",
		},
	]);
	expect(uploads).toEqual(["post"]);
	await page.keyboard.press("Escape");
	await expect(trigger).toBeFocused();
});

test("只有创建权限也能从新建页导入，不覆盖正在写的文章或暴露受限链接", async ({
	context,
	page,
}) => {
	await loadClient(context);
	await authenticated(context, ["admin:access", "post:create"]);
	await context.route("**/api/v1/admin/posts/import-markdown/prepare", (route) =>
		route.fulfill({ json: { data: [{ title: "导入稿" }] } }),
	);
	await context.route("**/api/v1/admin/posts/import-markdown", (route) =>
		route.fulfill({
			status: 201,
			json: { data: { id: "imported", title: "导入稿", status: "draft" } },
		}),
	);
	await openClientPage(page, "/admin/posts/new");
	const title = page.getByRole("textbox", { name: "文章标题" });
	await title.fill("尚未保存的文章");
	const trigger = page.getByRole("button", { name: "导入 Markdown" });
	await trigger.click();
	const dialog = page.getByRole("dialog", { name: "导入 Markdown" });
	await dialog.getByLabel("选择 Markdown 和图片").setInputFiles({
		name: "导入稿.md",
		mimeType: "text/markdown",
		buffer: Buffer.from("这是另一篇文章。"),
	});
	const draft = page.waitForRequest("**/api/v1/admin/posts/import-markdown");
	await dialog.getByRole("button", { name: "生成草稿" }).click();
	expect((await draft).postDataJSON()).toEqual({
		title: "导入稿",
		content_md: "这是另一篇文章。",
	});
	await expect(dialog.getByRole("status")).toContainText("已生成 1 篇草稿，0 篇未导入");
	await expect(dialog.getByRole("link", { name: /编辑草稿/ })).toHaveCount(0);
	await page.keyboard.press("Escape");
	await expect(trigger).toBeFocused();
	await expect(title).toHaveValue("尚未保存的文章");
	await expect(page).toHaveURL(/\/admin\/posts\/new$/);
});

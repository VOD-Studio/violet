import { expect, type Page, test } from "@playwright/test";
import { loadClient } from "./client";
import { PROJECTS_FIXTURE } from "./mock-data.mjs";
import { collectDiagnostics } from "./support.ts";

const TITLES = PROJECTS_FIXTURE.map((project) => project.title);

const row = (page: Page, title: string) =>
	page.getByRole("heading", { level: 2, name: title }).locator("xpath=ancestor::li[1]");

async function open(page: Page) {
	await page.goto("/projects");
	await expect(page.getByRole("heading", { level: 1, name: "项目" })).toBeVisible();
	await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveCount(
		TITLES.length,
	);
}

test.describe("项目列表", () => {
	test("一行显示状态、简介、技术栈和正式发布", async ({ page, context }) => {
		await loadClient(context);
		const diagnostics = collectDiagnostics(page);
		await open(page);

		const first = row(page, "路线图契约项目");
		await expect(first.getByText("进行中", { exact: true })).toBeVisible();
		await expect(first.getByText("用于项目详情页验收的样例项目。")).toBeVisible();
		await expect(first.getByRole("list", { name: "技术栈" }).getByRole("listitem")).toHaveText([
			"Go",
			"React",
			"PostgreSQL",
		]);
		const stable = row(page, "Alpha 无摘要");
		await expect(stable.getByText("稳定迭代")).toBeVisible();
		await expect(stable.getByRole("link", { name: "v1.4.0" })).toHaveAttribute(
			"href",
			"https://github.com/violet-contract/alpha/releases/tag/v1.4.0",
		);
		await expect(stable.getByText(/10月29日/)).toBeVisible();
		await expect(stable.getByText("一共 12 版")).toBeVisible();
		await expect(row(page, "Zeta 工具").getByText("已归档")).toBeVisible();
		expect(diagnostics).toEqual([]);
	});

	test("项目按后端给出的站主顺序排列，不按标题或时间重排", async ({ page, context }) => {
		await loadClient(context);
		await open(page);

		await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveText(TITLES);
		expect([...TITLES].sort()).not.toEqual(TITLES);
	});

	test("页面直出时就在 HTML 里：全部项目、版本与顺序", async ({ request }) => {
		const response = await request.get("/projects");

		expect(response.status()).toBe(200);
		const markup = (await response.text()).replace(/<script[\s\S]*?<\/script>/g, "");
		const positions = TITLES.map((title) => markup.indexOf(title));
		expect(positions.every((position) => position > 0)).toBe(true);
		expect([...positions].sort((a, b) => a - b)).toEqual(positions);
		expect(markup).toContain("v1.4.0");
	});

	test("服务端直达已归档筛选时只直出归档项目", async ({ request }) => {
		const response = await request.get("/projects?status=archived");

		expect(response.status()).toBe(200);
		const markup = (await response.text()).replace(/<script[\s\S]*?<\/script>/g, "");
		expect(markup).toContain("Zeta 工具");
		expect(markup).toContain("空路线图项目");
		expect(markup).not.toContain("路线图契约项目");
		expect(markup).not.toContain("Alpha 无摘要");
	});

	test("状态可直达与用方向键切换，浏览器后退恢复筛选，不逐卡请求", async ({ page, context }) => {
		await loadClient(context);
		const detailRequests: string[] = [];
		page.on("request", (request) => {
			if (new URL(request.url()).pathname.startsWith("/api/v1/projects/")) {
				detailRequests.push(request.url());
			}
		});
		await page.goto("/projects?status=active");

		const filters = page.getByRole("radiogroup", { name: "筛选项目状态" });
		const active = filters.getByRole("radio", { name: "进行中" });
		const archived = filters.getByRole("radio", { name: "已归档" });
		const titles = page.getByRole("main").getByRole("heading", { level: 2 });
		await expect(active).toBeChecked();
		await expect(titles).toHaveText(["路线图契约项目", "Alpha 无摘要"]);

		await active.focus();
		await page.keyboard.press("ArrowRight");
		await expect(archived).toBeFocused();
		await expect(archived).toBeChecked();
		await expect(page).toHaveURL(/\/projects\?status=archived$/);
		await expect(titles).toHaveText(["Zeta 工具", "空路线图项目"]);
		await row(page, "Zeta 工具").getByRole("link", { name: "Zeta 工具" }).hover();

		await expect(filters.getByRole("radio", { name: /全部\s*4/ })).not.toBeChecked();
		await filters.getByText("全部").click();
		await expect(page).toHaveURL(/\/projects$/);
		await expect(titles).toHaveText(TITLES);
		await page.goBack();
		await expect(archived).toBeChecked();
		await expect(titles).toHaveText(["Zeta 工具", "空路线图项目"]);
		expect(detailRequests).toEqual([]);
	});
});

test.describe("进入详情页", () => {
	test("点击简介（不只是名字）进入该项目的详情页", async ({ page, context }) => {
		await loadClient(context);
		await open(page);

		// 以真实坐标点击铺在简介上面的链接。
		const label = row(page, "路线图契约项目").getByText("用于项目详情页验收的样例项目。");
		await label.scrollIntoViewIfNeeded();
		const bounds = await label.boundingBox();
		if (!bounds) throw new Error("description is not visible");
		await page.mouse.click(bounds.x + 10, bounds.y + 8);

		await expect(page).toHaveURL(/\/projects\/roadmap-contract$/);
		await expect(page.getByRole("heading", { level: 1, name: "路线图契约项目" })).toBeVisible();
	});

	test("键盘：Tab 到标题链接，整行出现聚焦环，Enter 进入详情页", async ({ page, context }) => {
		await loadClient(context);
		await open(page);
		const first = row(page, "路线图契约项目");
		const link = first.getByRole("link", { name: "路线图契约项目" });
		await link.focus();
		await page.keyboard.press("Shift+Tab");
		await page.keyboard.press("Tab");

		await expect(link).toBeFocused();
		const outline = await link.evaluate((node) => {
			const { outlineStyle, width } = getComputedStyle(node, "::after");
			return { outlineStyle, width: Number.parseFloat(width) };
		});
		const bounds = await first.boundingBox();
		expect(outline.outlineStyle).toBe("solid");
		expect(outline.width).toBeCloseTo(bounds?.width ?? 0, 0);
		await page.keyboard.press("Enter");

		await expect(page).toHaveURL(/\/projects\/roadmap-contract$/);
		await expect(page.getByRole("heading", { level: 1, name: "路线图契约项目" })).toBeVisible();
	});

	test("标题链接指向项目详情，独立文档和外部入口不被整行链接覆盖", async ({ page, context }) => {
		await loadClient(context);
		await open(page);

		for (const project of PROJECTS_FIXTURE) {
			const item = row(page, project.title);
			await expect(item.getByRole("link", { name: project.title })).toHaveAttribute(
				"href",
				`/projects/${project.slug}`,
			);
		}

		const first = row(page, "路线图契约项目");
		const github = first.getByRole("link", { name: "源码" });
		await expect(github).toHaveAttribute("href", "https://github.com/example/roadmap-contract");
		await expect(github.locator("svg")).toBeVisible();
		await expect(first.getByRole("link", { name: "打开看看" })).toHaveAttribute(
			"href",
			"https://example.com/demo",
		);
		await expect(row(page, "Zeta 工具").getByRole("link")).toHaveCount(1);
		await first.getByRole("link", { name: "文档" }).click();
		await expect(page).toHaveURL(/\/projects\/roadmap-empty$/);
		await expect(page.getByRole("heading", { level: 1, name: "空路线图项目" })).toBeVisible();
	});
});

test.describe("明暗与窄屏", () => {
	test("暗色模式：深色底、浅色字，控制台无错误", async ({ page, context }) => {
		await loadClient(context);
		const diagnostics = collectDiagnostics(page);
		await context.addInitScript(() => localStorage.setItem("theme", "dark"));
		await open(page);

		await expect(page.locator("html")).toHaveClass(/dark/);
		const style = await row(page, "路线图契约项目").evaluate((node) => {
			const toRgb = (css: string) => {
				const context = document.createElement("canvas").getContext("2d");
				if (!context) throw new Error("no 2d context");
				context.fillStyle = css;
				context.fillRect(0, 0, 1, 1);
				return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
			};
			const title = node.querySelector("h2") as HTMLElement;
			return {
				card: toRgb(getComputedStyle(node).backgroundColor),
				text: toRgb(getComputedStyle(title).color),
				page: toRgb(getComputedStyle(document.body).backgroundColor),
			};
		});
		expect(Math.min(...style.text)).toBeGreaterThan(150);
		expect(Math.max(...style.page)).toBeLessThan(80);
		expect(Math.max(...style.card)).toBeLessThan(100);
		expect(diagnostics).toEqual([]);
	});

	test.describe("1440px", () => {
		test.use({ viewport: { width: 1440, height: 900 } });

		test("标题和筛选同排，项目一件一行，版本和入口各自对齐", async ({ page, context }) => {
			await loadClient(context);
			await open(page);

			const heading = await page.getByRole("heading", { level: 1 }).boundingBox();
			const filter = await page
				.getByRole("radiogroup", { name: "筛选项目状态" })
				.boundingBox();
			const first = await row(page, "路线图契约项目").boundingBox();
			const second = await row(page, "Zeta 工具").boundingBox();
			const source = (title: string) =>
				row(page, title).getByRole("list", { name: "技术栈" }).boundingBox();
			const [firstStack, secondStack] = [
				await source("路线图契约项目"),
				await source("Zeta 工具"),
			];
			if (!heading || !filter || !first || !second || !firstStack || !secondStack) {
				throw new Error("project overview layout is not visible");
			}
			expect(filter.x).toBeGreaterThan(heading.x + heading.width);
			expect(first.width).toBeCloseTo(1200, 0);
			expect(second.x).toBeCloseTo(first.x, 0);
			expect(second.y - first.y - first.height).toBeCloseTo(5, 0);
			expect(secondStack.x).toBeCloseTo(firstStack.x, 0);
		});
	});

	test.describe("390px", () => {
		test.use({ viewport: { width: 390, height: 844 } });

		test("简介在名字下方，页面没有横向溢出", async ({ page, context }) => {
			await loadClient(context);
			const diagnostics = collectDiagnostics(page);
			await open(page);

			const first = row(page, "路线图契约项目");
			const title = await first.getByRole("heading", { level: 2 }).boundingBox();
			const summary = await first.getByText("用于项目详情页验收的样例项目。").boundingBox();
			expect((summary?.y ?? 0) > (title?.y ?? 0) + (title?.height ?? 0)).toBe(true);
			const firstBox = await first.boundingBox();
			const secondBox = await row(page, "Zeta 工具").boundingBox();
			if (!firstBox || !secondBox) throw new Error("project cards are not visible");
			expect(firstBox.x).toBeCloseTo(secondBox.x, 0);
			expect(secondBox.y).toBeGreaterThan(firstBox.y + firstBox.height);
			const overflow = await page.evaluate(
				() =>
					Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) -
					window.innerWidth,
			);
			expect(overflow).toBeLessThanOrEqual(0);
			expect(diagnostics).toEqual([]);
		});
	});
});

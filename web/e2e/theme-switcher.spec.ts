import { expect, type Locator, type Page, test } from "@playwright/test";
import { generateScales, normalizeTheme } from "@violetjs/theme";
import {
	parseCustomThemeCookie,
	parseThemeCookie,
	resolvePresetTheme,
} from "../src/shared/lib/theme-preference";
import { THEME_PRESETS } from "../src/shared/lib/theme-presets";
import { LEGACY_SHELL_PAGE } from "./support";
import { appearanceContext, canonicalColor, scopeColors } from "./theme-harness";

const cookieHeader = async (page: Page) =>
	(await page.context().cookies()).map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");

/** 「季节与外观」入口常驻在顶栏右药丸，直接点开面板。 */
async function openThemePanel(page: Page) {
	const header = page.locator("header").first();
	await header.getByRole("button", { name: /^季节与外观：/ }).click();
	await expect(page.getByRole("dialog", { name: "季节与外观", exact: true })).toBeVisible();
}

test("切换主题后即时生效，刷新与再次访问后保持", async ({ browser }) => {
	const context = await appearanceContext(browser, "light");
	const page = await context.newPage();
	await page.goto(LEGACY_SHELL_PAGE, { waitUntil: "load" });
	const season = resolvePresetTheme("follow", new Date());
	await expect(page.locator("html")).toHaveAttribute("data-theme", season);

	const target = season === "winter" ? "spring" : "winter";
	const title = target === "winter" ? "冬 · 初雪" : "春 · 花朝";
	await openThemePanel(page);
	await page
		.getByRole("radiogroup", { name: "主题", exact: true })
		.getByRole("radio", { name: title, exact: true })
		.click();
	await expect(page.locator("html")).toHaveAttribute("data-theme", target);
	await expect
		.poll(async () =>
			parseThemeCookie(
				(await context.cookies())
					.map((cookie) => `${cookie.name}=${cookie.value}`)
					.join("; "),
			),
		)
		.toBe(target);
	await expect(
		page
			.locator("header")
			.first()
			.getByRole("button", {
				name: `季节与外观：${THEME_PRESETS[target].name}`,
				includeHidden: true,
			}),
	).toBeAttached();

	await page.reload({ waitUntil: "load" });
	await expect(page.locator("html")).toHaveAttribute("data-theme", target);
	const revisit = await context.newPage();
	await revisit.goto(LEGACY_SHELL_PAGE, { waitUntil: "load" });
	await expect(revisit.locator("html"), "再次访问仍是所选主题").toHaveAttribute(
		"data-theme",
		target,
	);
	await revisit.close();
	await openThemePanel(page);
	await expect(
		page
			.getByRole("radiogroup", { name: "主题", exact: true })
			.getByRole("radio", { name: title, exact: true }),
	).toHaveAttribute("aria-checked", "true");

	await page.getByRole("radio", { name: "跟随季节", exact: true }).click();
	await expect(page.locator("html")).toHaveAttribute("data-theme", season);
	await page.reload({ waitUntil: "load" });
	await expect(page.locator("html")).toHaveAttribute("data-theme", season);
	await expect(
		page
			.locator("header")
			.first()
			.getByRole("button", { name: `季节与外观：${THEME_PRESETS[season].name}` }),
	).toBeAttached();
	await context.close();
});

test("键盘可打开设置并切换主题，Escape 关闭后焦点回到入口", async ({ browser }) => {
	const context = await appearanceContext(browser, "dark");
	const page = await context.newPage();
	await page.goto(LEGACY_SHELL_PAGE, { waitUntil: "load" });
	const season = resolvePresetTheme("follow", new Date());
	const target = season === "summer" ? "autumn" : "summer";
	const title = target === "summer" ? "夏 · 荷风" : "秋 · 桂月";

	// 入口常驻在右药丸，从中药丸末尾的搜索按钮 Tab 过去，键盘可达
	const header = page.locator("header").first();
	const trigger = header.getByRole("button", { name: /^季节与外观：/ });
	await header.getByRole("button", { name: /^搜索/ }).focus();
	for (let step = 0; step < 6; step++) {
		if (await trigger.evaluate((element) => element === document.activeElement)) break;
		await page.keyboard.press("Tab");
	}
	await expect(trigger).toBeFocused();
	await expect(trigger).toBeVisible();
	await page.keyboard.press("Enter");
	const panel = page.getByRole("dialog", { name: "季节与外观", exact: true });
	await expect(panel).toBeVisible();
	const group = panel.getByRole("radiogroup", { name: "主题", exact: true });
	const current = group.getByRole("radio", { name: "跟随季节", exact: true });
	await expect(current).toHaveAttribute("aria-checked", "true");
	// 面板顶部先是外观三段与「自定义」按钮，再到主题单选组，Tab 要多走几步
	for (let step = 0; step < 10; step++) {
		if (await current.evaluate((element) => element === document.activeElement)) break;
		await page.keyboard.press("Tab");
	}
	await expect(current).toBeFocused();
	const option = group.getByRole("radio", { name: title, exact: true });
	for (const name of ["春 · 花朝", "夏 · 荷风", "秋 · 桂月"]) {
		await page.keyboard.press("ArrowRight");
		await expect(group.getByRole("radio", { name, exact: true })).toBeFocused();
		if (name === title) {
			break;
		}
	}
	await expect(option).toBeFocused();
	await page.keyboard.press("Space");
	await expect(page.locator("html")).toHaveAttribute("data-theme", target);
	await expect(option).toHaveAttribute("aria-checked", "true");
	await expect(panel).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(panel).toBeHidden();
	await expect(trigger).toBeFocused();
	await context.close();
});

test("移动端导航面板可以选择主题", async ({ browser }) => {
	const context = await appearanceContext(browser, "light");
	const page = await context.newPage();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(LEGACY_SHELL_PAGE, { waitUntil: "load" });
	const season = resolvePresetTheme("follow", new Date());
	const target = season === "spring" ? "summer" : "spring";
	const title = target === "spring" ? "春 · 花朝" : "夏 · 荷风";

	await page
		.getByRole("button", { name: /展开全部导航$/ })
		.first()
		.click();
	const option = page
		.getByRole("radiogroup", { name: "主题" })
		.getByRole("radio", { name: title });
	await option.click();
	await expect(page.locator("html")).toHaveAttribute("data-theme", target);
	await expect(option).toHaveAttribute("aria-checked", "true");
	await page.reload({ waitUntil: "load" });
	await expect(page.locator("html")).toHaveAttribute("data-theme", target);

	await page
		.getByRole("button", { name: /展开全部导航$/ })
		.first()
		.click();
	await page.getByRole("button", { name: "自定义主题", exact: true }).click();
	await expect(page.getByRole("dialog", { name: "自定义主题" })).toBeVisible();
	await context.close();
});

test("自定义主题：实时预览，应用后刷新仍生效，选回预设即清除", async ({ browser }) => {
	const context = await appearanceContext(browser, "light");
	const page = await context.newPage();
	await page.goto(LEGACY_SHELL_PAGE, { waitUntil: "load" });
	const season = resolvePresetTheme("follow", new Date());

	await openThemePanel(page);
	await page.getByRole("button", { name: "自定义主题", exact: true }).click();
	const dialog = page.getByRole("dialog", { name: "自定义主题" });
	await expect(dialog).toBeVisible();
	const input = dialog.getByLabel("种子色", { exact: true });
	await input.fill("#12");
	await expect(dialog.getByRole("button", { name: "应用" })).toBeDisabled();

	await input.fill("#2B6CB0");
	const expected = normalizeTheme({ version: 1, seed: "#2b6cb0" });
	const { material } = generateScales(expected, { appearance: "light" });
	// 中性色不随种子变；浅色预览卡：主要按钮取墨色，链接取材质强调色，选中态是装饰色 16% 叠纸片底
	const fixed = await scopeColors(page, "html", ["neutral-12", "material-sheet"]);
	const preview = dialog.getByRole("group", { name: "生成结果预览" });
	const computed = (target: Locator, property: "color" | "backgroundColor") =>
		target.first().evaluate((element, key) => getComputedStyle(element)[key], property);
	await expect
		.poll(() => computed(preview.getByText("链接", { exact: true }), "color"))
		.toBe(await canonicalColor(page, material.accent));
	expect(
		await computed(preview.getByRole("button", { name: "主要按钮" }), "backgroundColor"),
	).toBe(fixed["neutral-12"].value);
	expect(await computed(preview.getByText("已选中", { exact: true }), "backgroundColor")).toBe(
		await canonicalColor(
			page,
			`color-mix(in oklab, ${material.deco} 16%, ${fixed["material-sheet"].value})`,
		),
	);

	await dialog.getByRole("button", { name: "应用" }).click();
	await expect(page.locator("html")).toHaveAttribute("data-theme", "custom");
	await expect
		.poll(async () => parseCustomThemeCookie(await cookieHeader(page)))
		.toEqual(expected);

	await page.reload({ waitUntil: "load" });
	await expect(page.locator("html")).toHaveAttribute("data-theme", "custom");
	await expect(
		page.locator("header").first().getByRole("button", { name: "季节与外观：自定义" }),
	).toBeAttached();
	await openThemePanel(page);
	await expect(page.getByRole("button", { name: "自定义主题", exact: true })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await page.getByRole("radio", { name: "跟随季节", exact: true }).click();
	await expect(page.locator("html")).toHaveAttribute("data-theme", season);
	await expect.poll(async () => parseCustomThemeCookie(await cookieHeader(page))).toBeNull();
	expect(parseThemeCookie(await cookieHeader(page))).toBe("follow");
	await context.close();
});

import { describe, expect, it } from "vitest";
import { generateCustomThemeCss } from "../theme-css";
import { generateThemePresetsCss } from "../theme-presets-css";

describe("主题色阶 CSS 生成", () => {
	it("四季预设与自定义主题只覆盖品牌与强调色，不改写背景与面板中性色", () => {
		const presetCss = generateThemePresetsCss();
		const customCss = generateCustomThemeCss({
			version: 1,
			seed: "#e11d48",
			knobs: { neutralChroma: 0.025, accentChroma: 0.0974 },
		});

		for (const css of [presetCss, customCss]) {
			expect(css).toContain("--brand-9:");
			expect(css).toContain("--material-deco:");
			expect(css).toContain("--material-accent:");

			expect(css).not.toMatch(/--neutral-/);
			expect(css).not.toMatch(/--material-page:/);
			expect(css).not.toMatch(/--material-sheet:/);
			expect(css).not.toMatch(/--material-sunk:/);
			expect(css).not.toMatch(/--material-rule2?:/);
		}
	});
});

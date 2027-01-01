import { devices, expect, test } from "@playwright/test";
import { prepareChat } from "./chat-harness";

const { defaultBrowserType: _browser, ...phone } = devices["Pixel 7"];

test.describe("手机", () => {
	test.use(phone);

	test("有未读时从首页菜单进聊天，等脚本期间不会卡死，页头不会叠成两份", async ({ page }) => {
		await prepareChat(page, { unread: 1 });
		await page.goto("/");
		await expect(page).toHaveTitle(/^\(1 条未读\) /);
		// 聊天的脚本晚到，这段时间地址已经变了，画面还是首页
		await page.route("**/assets/**", async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 800));
			await route.fallback();
		});
		await page.evaluate(() => {
			const seen = { most: 0 };
			Object.assign(window, { headers: seen });
			new MutationObserver(() => {
				seen.most = Math.max(
					seen.most,
					document.querySelectorAll('header[style*="site-header"]').length,
				);
			}).observe(document.body, { childList: true, subtree: true });
		});

		await page.getByRole("button", { name: "菜单，1 条未读" }).tap();
		await page.locator('a[href="/chat"]:visible').first().tap({ timeout: 10_000 });

		await expect(page.getByRole("heading", { name: "聊天", exact: true })).toBeVisible();
		await expect(page).toHaveTitle("(1 条未读) Violet");
		const most = await page.evaluate(
			() => (window as unknown as { headers: { most: number } }).headers.most,
		);
		expect(most).toBeLessThanOrEqual(1);
	});
});

for (const path of ["/chat?c=c1", "/chat/confirm/a1", "/settings"]) {
	test(`游客打开 ${path} 由服务端直接转到登录页`, async ({ page, request }) => {
		const response = await request.get(path, { maxRedirects: 0 });
		expect(response.status()).toBe(307);
		const target = new URL(response.headers().location, "http://localhost");
		expect(target.pathname).toBe("/login");
		expect(target.searchParams.get("redirect")).toBe(path);

		const errors: string[] = [];
		page.on("pageerror", (error) => errors.push(error.message));
		await page.goto(path);
		await expect(page.getByRole("heading", { name: /登录/ }).first()).toBeVisible();
		expect(errors).toEqual([]);
	});
}

import { expect, test } from "@playwright/test";
import { loadClient } from "./client";

const PATHS = [
	"/",
	"/blog",
	"/blog/contract-post-1",
	"/blog/archive",
	"/blog/series",
	"/blog/series/contract-series",
	"/journal",
	"/galleries",
	"/galleries/contract-gallery",
	"/friends",
	"/tweets",
	"/changelog",
];

// 日期线两侧各取一个，和服务器必有一个不在同一天
for (const timezoneId of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
	test(`登录后在 ${timezoneId} 打开，首屏和服务端一致`, async ({ browser, baseURL }) => {
		const context = await browser.newContext({ timezoneId, baseURL });
		await context.addCookies([
			{ name: "contract_admin", value: "1", url: "http://127.0.0.1:4173" },
		]);
		await loadClient(context);
		for (const path of PATHS) {
			const page = await context.newPage();
			const errors: string[] = [];
			page.on("pageerror", (error) => errors.push(error.message.slice(0, 120)));
			await page.goto(path);
			await page.waitForTimeout(800);
			expect(errors, path).toEqual([]);
			await page.close();
		}
		await context.close();
	});
}

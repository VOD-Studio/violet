import { describe, expect, it } from "vitest";
import { internalHref } from "../internal-href";

const origin = "https://site.test";

describe("internalHref", () => {
	it.each([
		["/blog/a?x=1#h", "/blog/a?x=1#h"],
		["https://site.test/tweets", "/tweets"],
		["/journal", "/journal"],
	])("站内页面 %s 交给路由", (address, href) => {
		expect(internalHref(address, origin)).toBe(href);
	});

	it.each([
		"//evil.test/x",
		"https://evil.test/blog",
		"javascript:alert(1)",
		"/\\evil.test",
		"/api/v1/posts",
		"/uploads/a.png",
		"/mofubot/admin/",
		"/feed.xml",
		"http://[",
	])("%s 不交给路由", (address) => {
		expect(internalHref(address, origin)).toBeNull();
	});
});

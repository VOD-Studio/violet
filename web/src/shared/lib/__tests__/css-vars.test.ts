import { cssColorToHex } from "@shared/lib/css-vars";
import { describe, expect, it } from "vitest";

describe("cssColorToHex", () => {
	it("hex 输入规范化为小写六位，丢掉透明度", () => {
		expect(cssColorToHex("#FFFFFF")).toBe("#ffffff");
		expect(cssColorToHex("#abcdef88")).toBe("#abcdef");
	});

	it("rgb() 转六位十六进制", () => {
		expect(cssColorToHex("rgb(255, 0, 0)")).toBe("#ff0000");
		expect(cssColorToHex("rgb(10, 10, 10)")).toBe("#0a0a0a");
	});

	it("空值返回 null，不变黑", () => {
		for (const empty of ["", "   ", null, undefined]) expect(cssColorToHex(empty)).toBeNull();
	});
});

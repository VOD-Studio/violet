import { expect, it } from "vitest";
import { composerInset, composerNeck } from "../composer-neck";

it("相连时有水颈，分开后断掉", () => {
	expect(composerNeck(0, 120)).toMatch(/^M.*Z$/);
	expect(composerNeck(0, 120)).not.toContain("NaN");
	expect(composerNeck(0.7, 120)).toBe("");
	expect(composerNeck(1, 120)).toBe("");
});

it("弹簧冲过头时不越界", () => {
	expect(composerInset(1.3)).toBe(composerInset(1));
	expect(composerNeck(-0.2, 120)).toBe(composerNeck(0, 120));
});

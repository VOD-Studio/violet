import { expect, it } from "vitest";
import { normalizeChatMath } from "../chat-math";

it("几种公式标记都换成双美元符号", () => {
	expect(normalizeChatMath("由 \\(a^2\\) 得")).toBe("由 $$a^2$$ 得");
	expect(normalizeChatMath("设 $x$，则 $y = 2x$。")).toBe("设 $$x$$，则 $$y = 2x$$。");
	expect(normalizeChatMath("得\\[E = mc^2\\]完")).toBe("得\n\n$$\nE = mc^2\n$$\n\n完");
	expect(normalizeChatMath("$$\na\n$$")).toBe("$$\na\n$$");
});

it("价钱和代码不当成公式", () => {
	for (const text of ["从 $5 涨到 $8", "一共 $5$", "运行 `echo $A_B$`", "```sh\n$a = 1$\n```"]) {
		expect(normalizeChatMath(text)).toBe(text);
	}
});

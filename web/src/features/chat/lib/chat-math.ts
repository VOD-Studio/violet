/** 代码块和行内代码，里面的符号原样保留。 */
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/;
const DISPLAY = /\\\[([\s\S]+?)\\\]/g;
const INLINE = /\\\(([^\n]+?)\\\)/g;
/** 一对单独的 `$`，紧贴里面的内容。 */
const SINGLE = /(?<![\\$\w])\$(?![\s$])([^$\n]*?[^\s$\\])\$(?![$\w])/g;
/** 像公式而不像价钱：有上下标、等号或命令，或者只是一个字母。 */
const FORMULA = /[\\^_={}]|^[a-zA-Z]$/;

/**
 * 把模型常写的几种公式标记统一成 `$$…$$`，由 remark-math 接着解析。
 *
 * @remarks `\[…\]` 独占一段；单个 `$` 只有里面像公式才算，「$5 到 $8」不会被当成公式。
 */
export function normalizeChatMath(text: string): string {
	if (!/[$\\]/.test(text)) return text;
	return text
		.split(CODE)
		.map((part, index) =>
			index % 2 === 1
				? part
				: part
						.replace(DISPLAY, (_, latex: string) => `\n\n$$\n${latex.trim()}\n$$\n\n`)
						.replace(INLINE, (_, latex: string) => `$$${latex.trim()}$$`)
						.replace(SINGLE, (whole, latex: string) =>
							FORMULA.test(latex) ? `$$${latex}$$` : whole,
						),
		)
		.join("");
}

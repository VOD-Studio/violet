/**
 * 解析模型回答中常见的 Markdown，产出语法树而不是 HTML。
 * 渲染时逐节点创建元素，因此回答里的标签和脚本只会当作文字显示。
 */

export type Inline =
	| { type: "text"; text: string }
	| { type: "code"; text: string }
	| { type: "strong" | "em" | "del"; children: Inline[] }
	| { type: "link"; href: string; children: Inline[] }
	| { type: "break" };

export type Block =
	| { type: "paragraph"; children: Inline[] }
	| { type: "heading"; level: number; children: Inline[] }
	| { type: "code"; language: string; text: string }
	| { type: "quote"; children: Block[] }
	| { type: "list"; ordered: boolean; start: number; items: Block[][] }
	| { type: "table"; head: Inline[][]; rows: Inline[][][] }
	| { type: "rule" };

/** 只允许网页链接，拒绝 javascript: 等地址 */
export function safeHref(href: string): string | null {
	return /^(https?:\/\/|\/(?!\/)|#|mailto:)/i.test(href) ? href : null;
}

const INLINE =
	/(`+)([\s\S]+?)\1|\*\*([^\s*][\s\S]*?)\*\*|~~([\s\S]+?)~~|\*([^\s*][^*\n]*?)\*|!?\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|(https?:\/\/[^\s<>()（），。；、！？"'「」]+)|( {2,}\n|\\\n|\n)/;

export function parseInline(source: string): Inline[] {
	const out: Inline[] = [];
	let rest = source;
	while (rest) {
		const match = INLINE.exec(rest);
		if (!match) {
			out.push({ type: "text", text: rest });
			break;
		}
		if (match.index > 0) out.push({ type: "text", text: rest.slice(0, match.index) });
		const [whole, , code, strong, del, em, label, href, bare] = match;
		if (code !== undefined) out.push({ type: "code", text: code.trim() || code });
		else if (strong !== undefined) out.push({ type: "strong", children: parseInline(strong) });
		else if (del !== undefined) out.push({ type: "del", children: parseInline(del) });
		else if (em !== undefined) out.push({ type: "em", children: parseInline(em) });
		else if (href !== undefined) {
			const safe = safeHref(href);
			const children = parseInline(label || href);
			if (safe) out.push({ type: "link", href: safe, children });
			else out.push(...children);
		} else if (bare !== undefined) {
			const url = bare.replace(/[.,;:!?]+$/, "");
			out.push({ type: "link", href: url, children: [{ type: "text", text: url }] });
			if (url !== bare) out.push({ type: "text", text: bare.slice(url.length) });
		} else out.push({ type: "break" });
		rest = rest.slice(match.index + whole.length);
	}
	return out;
}

const LIST = /^(\s*)(?:([-*+])|(\d{1,9})[.)])\s+(.*)$/;
const cells = (line: string) =>
	line
		.trim()
		.replace(/^\||\|$/g, "")
		.split("|")
		.map((cell) => parseInline(cell.trim()));

export function parse(source: string): Block[] {
	const lines = source.replace(/\r\n?/g, "\n").split("\n");
	const blocks: Block[] = [];
	let paragraph: string[] = [];
	const flush = () => {
		if (paragraph.length) blocks.push({ type: "paragraph", children: parseInline(paragraph.join("\n")) });
		paragraph = [];
	};
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] as string;
		const fence = /^\s*(`{3,}|~{3,})\s*(\S*)/.exec(line);
		if (fence) {
			flush();
			const body: string[] = [];
			// 回答还在生成时代码块可能没有结尾，此时把剩余内容都当作代码。
			while (++i < lines.length && !(lines[i] as string).trim().startsWith(fence[1] as string)) body.push(lines[i] as string);
			blocks.push({ type: "code", language: fence[2] ?? "", text: body.join("\n") });
			continue;
		}
		if (!line.trim()) {
			flush();
			continue;
		}
		const heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
		if (heading) {
			flush();
			blocks.push({ type: "heading", level: (heading[1] as string).length, children: parseInline(heading[2] as string) });
			continue;
		}
		if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
			flush();
			blocks.push({ type: "rule" });
			continue;
		}
		if (/^\s*>/.test(line)) {
			flush();
			const body: string[] = [];
			for (; i < lines.length && /^\s*>/.test(lines[i] as string); i++) body.push((lines[i] as string).replace(/^\s*> ?/, ""));
			i--;
			blocks.push({ type: "quote", children: parse(body.join("\n")) });
			continue;
		}
		if (line.includes("|") && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? "")) {
			flush();
			const head = cells(line);
			const rows: Inline[][][] = [];
			for (i += 2; i < lines.length && (lines[i] as string).includes("|"); i++) rows.push(cells(lines[i] as string));
			i--;
			blocks.push({ type: "table", head, rows });
			continue;
		}
		const item = LIST.exec(line);
		if (item) {
			flush();
			const ordered = item[3] !== undefined;
			const indent = (item[1] as string).length;
			const items: string[][] = [];
			for (; i < lines.length; i++) {
				const current = lines[i] as string;
				const next = LIST.exec(current);
				if (next && (next[1] as string).length <= indent + 1) {
					if ((next[3] !== undefined) !== ordered) break;
					items.push([next[4] as string]);
				} else if (current.trim() && /^\s{2,}/.test(current)) items.at(-1)?.push(current.replace(/^\s{2,4}/, ""));
				else if (!current.trim() && /^\s{2,}\S/.test(lines[i + 1] ?? "")) items.at(-1)?.push("");
				else if (!current.trim() && LIST.test(lines[i + 1] ?? "")) continue;
				else break;
			}
			i--;
			blocks.push({ type: "list", ordered, start: Number(item[3] ?? 1), items: items.map((lines) => parse(lines.join("\n"))) });
			continue;
		}
		paragraph.push(line);
	}
	flush();
	return blocks;
}

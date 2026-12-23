import ts from "typescript";

/** 后台的界面文字直接用中文写在源码里。构建时把它们换成按语言查表的调用，译文在 src/admin/locales 里 */

const CJK = /[\u3000-\u30ff\u4e00-\u9fff\uff00-\uffef]/;

export interface Translated {
	code: string;
	/** 源码里出现的文字，{0} 是代入的内容 */
	messages: string[];
}

/** 按 JSX 的规则去掉换行和缩进 */
function flatten(text: string) {
	const lines = text.split(/\r?\n/);
	return lines
		.map((line, i) => {
			const start = i === 0 ? line : line.trimStart();
			return i === lines.length - 1 ? start : start.trimEnd();
		})
		.filter(Boolean)
		.join(" ");
}

const isElement = (node: ts.Node) => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node);
const hasElement = (node: ts.Node): boolean => isElement(node) || (ts.forEachChild(node, hasElement) ?? false);

/** 不显示给人看的字符串：模块路径、类型、属性名 */
function hidden(node: ts.Node) {
	const { parent } = node;
	return (
		ts.isImportDeclaration(parent) ||
		ts.isExportDeclaration(parent) ||
		ts.isLiteralTypeNode(parent) ||
		(ts.isPropertyAssignment(parent) && parent.name === node)
	);
}

export function translate(code: string, file: string): Translated {
	const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
	const messages: string[] = [];
	const call = (name: string, text: string, args: string[] = []) => {
		messages.push(text);
		return `${name}(${[JSON.stringify(text), ...args].join(", ")})`;
	};

	/** 节点转换后的源码，不包括它前面的空白和注释 */
	function convert(node: ts.Node): string {
		if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
			if (!CJK.test(node.text) || hidden(node)) return node.getText(source);
			const text = call("__t", node.text);
			return ts.isJsxAttribute(node.parent) ? `{${text}}` : text;
		}
		if (ts.isTemplateExpression(node)) {
			const text = node.head.text + node.templateSpans.map((span, i) => `{${i}}${span.literal.text}`).join("");
			if (CJK.test(text)) {
				return call(
					"__t",
					text,
					node.templateSpans.map((span) => convert(span.expression)),
				);
			}
		}
		if (ts.isJsxElement(node)) return convert(node.openingElement) + content(node.children) + convert(node.closingElement);
		if (ts.isJsxFragment(node)) return convert(node.openingFragment) + content(node.children) + convert(node.closingFragment);
		let out = "";
		let at = node.getStart(source, false);
		ts.forEachChild(node, (child) => {
			out += source.text.slice(at, child.getStart(source, false)) + convert(child);
			at = child.end;
		});
		return out + source.text.slice(at, node.end);
	}

	/** 一段话中间夹着变量和元素时合成一条，译文可以调整它们的顺序。首尾的图标等元素不算在内 */
	function content(children: readonly ts.JsxChild[]): string {
		const plain = (child: ts.JsxChild) => (ts.isJsxText(child) ? child.text : convert(child));
		if (!children.some((child) => ts.isJsxText(child) && CJK.test(child.text))) return children.map(plain).join("");
		const outside = (child: ts.JsxChild | undefined) =>
			child !== undefined && (ts.isJsxText(child) ? flatten(child.text) === "" : hasElement(child));
		let from = 0;
		let to = children.length;
		while (outside(children[from])) from++;
		while (outside(children[to - 1])) to--;
		const args: string[] = [];
		const text = children
			.slice(from, to)
			.map((child) => {
				if (ts.isJsxText(child)) return flatten(child.text);
				if (ts.isJsxExpression(child)) {
					if (!child.expression) return "";
					args.push(convert(child.expression));
				} else args.push(convert(child));
				return `{${args.length - 1}}`;
			})
			.join("");
		const merged = `{${call(args.length > 0 ? "__rich" : "__t", text, args)}}`;
		return children.slice(0, from).map(plain).join("") + merged + children.slice(to).map(plain).join("");
	}

	return { code: convert(source), messages };
}

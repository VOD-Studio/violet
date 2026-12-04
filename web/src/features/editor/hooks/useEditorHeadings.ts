import type { Editor } from "@tiptap/react";
import { useEffect, useMemo, useState } from "react";
import type { EditorHeading } from "../types";

/** 从 Markdown 源码提取 ATX 标题，跳过围栏代码块。 */
export function extractMarkdownHeadings(markdown: string): EditorHeading[] {
	const headings: EditorHeading[] = [];
	const lines = markdown.split(/\r?\n/);
	let fence: string | null = null;
	for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
		const line = lines[lineIndex];
		const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
		if (fenceMatch) {
			const marker = fenceMatch[1][0];
			if (!fence) {
				fence = marker;
			} else if (fence === marker) {
				fence = null;
			}
			continue;
		}
		if (fence) continue;
		const match = line.match(/^(#{1,4})\s+(.+?)\s*#*$/);
		if (!match) continue;
		const text = match[2].trim();
		if (!text) continue;
		headings.push({
			id: `md-${headings.length}-${lineIndex}`,
			level: match[1].length as 1 | 2 | 3 | 4,
			text,
			position: lineIndex,
		});
	}
	return headings;
}

/** 从 TipTap 文档节点提取 1–4 级标题及其 ProseMirror 位置。 */
function extractDocHeadings(editor: Editor): EditorHeading[] {
	if (editor.isDestroyed || !editor.schema) return [];
	const headings: EditorHeading[] = [];
	editor.state.doc.descendants((node, pos) => {
		if (node.type.name !== "heading") return;
		const level = Number(node.attrs.level);
		if (level < 1 || level > 4) return;
		const text = node.textContent.trim();
		if (!text) return;
		headings.push({
			id: `h-${headings.length}-${pos}`,
			level: level as 1 | 2 | 3 | 4,
			text,
			position: pos,
		});
	});
	return headings;
}

function sameHeadings(a: EditorHeading[], b: EditorHeading[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		if (a[i].level !== b[i].level || a[i].text !== b[i].text || a[i].position !== b[i].position)
			return false;
	}
	return true;
}

/** 监听富文本或源码内容，实时产出标题目录供外部目录栏定位。 */
export function useEditorHeadings(
	editor: Editor | null,
	sourceMode: boolean,
	sourceText: string,
): EditorHeading[] {
	const [docHeadings, setDocHeadings] = useState<EditorHeading[]>([]);

	useEffect(() => {
		if (!editor || sourceMode) return;
		const sync = () => {
			const next = extractDocHeadings(editor);
			setDocHeadings((prev) => (sameHeadings(prev, next) ? prev : next));
		};
		sync();
		editor.on("update", sync);
		return () => {
			editor.off("update", sync);
		};
	}, [editor, sourceMode]);

	const sourceHeadings = useMemo(
		() => (sourceMode ? extractMarkdownHeadings(sourceText) : []),
		[sourceMode, sourceText],
	);

	return sourceMode ? sourceHeadings : docHeadings;
}

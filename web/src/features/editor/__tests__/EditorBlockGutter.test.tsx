import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EditorBlockGutter, type HoveredBlock, moveTopLevelBlock } from "../ui/EditorBlockGutter";

beforeAll(() => {
	// jsdom 未实现 Range/Text 的几何测量，Tiptap focus() 的异步 scrollIntoView 会触发
	const emptyRect = (): DOMRect => ({
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		width: 0,
		height: 0,
		x: 0,
		y: 0,
		toJSON: () => ({}),
	});
	const emptyRects = () =>
		Object.assign([], {
			item: () => null,
		}) as unknown as DOMRectList;
	if (!Range.prototype.getClientRects) {
		Range.prototype.getClientRects = emptyRects;
	}
	if (!Range.prototype.getBoundingClientRect) {
		Range.prototype.getBoundingClientRect = emptyRect;
	}
	if (!("getClientRects" in Text.prototype)) {
		Object.defineProperty(Text.prototype, "getClientRects", {
			value: emptyRects,
			configurable: true,
		});
	}
	if (!("getBoundingClientRect" in Text.prototype)) {
		Object.defineProperty(Text.prototype, "getBoundingClientRect", {
			value: emptyRect,
			configurable: true,
		});
	}
});

function createTestEditor(content: string) {
	const element = document.createElement("div");
	document.body.appendChild(element);
	const editor = new Editor({
		element,
		extensions: [StarterKit],
		content,
	});
	return {
		editor,
		wrapper: element,
		destroy: () => {
			editor.destroy();
			element.remove();
		},
	};
}

describe("EditorBlockGutter 块级悬浮操作槽", () => {
	afterEach(() => {
		cleanup();
	});

	it("支持转为标题、复制一份与删除（含撤销），菜单不再保留冗余上移/下移按钮", async () => {
		const user = userEvent.setup();
		const { editor, wrapper, destroy } = createTestEditor("<p>第一段</p><p>第二段</p>");
		const el = editor.view.dom.children[0] as HTMLElement;
		const block: HoveredBlock = { index: 0, top: 0, element: el };
		const onClear = vi.fn();

		try {
			const { rerender } = render(
				<EditorBlockGutter
					editor={editor}
					wrapper={wrapper}
					block={block}
					menuOpen
					onMenuOpenChange={vi.fn()}
					onClear={onClear}
				/>,
			);

			expect(screen.queryByRole("menuitem", { name: "上移" })).toBeNull();
			expect(screen.queryByRole("menuitem", { name: "下移" })).toBeNull();

			// 转为标题 H2
			await user.click(screen.getByRole("menuitem", { name: "标题" }));
			expect(editor.getHTML()).toContain("<h2>第一段</h2>");

			// 复制一份
			rerender(
				<EditorBlockGutter
					editor={editor}
					wrapper={wrapper}
					block={block}
					menuOpen
					onMenuOpenChange={vi.fn()}
					onClear={onClear}
				/>,
			);
			await user.click(screen.getByRole("menuitem", { name: "复制一份" }));
			expect(editor.state.doc.childCount).toBe(3);

			// 删除第 2 块（「第二段」）
			rerender(
				<EditorBlockGutter
					editor={editor}
					wrapper={wrapper}
					block={{
						index: 2,
						top: 64,
						element: editor.view.dom.children[2] as HTMLElement,
					}}
					menuOpen
					onMenuOpenChange={vi.fn()}
					onClear={onClear}
				/>,
			);
			await user.click(screen.getByRole("menuitem", { name: "删除" }));
			expect(editor.getHTML()).not.toContain("第二段");
			// 撤销可恢复
			editor.commands.undo();
			expect(editor.getHTML()).toContain("第二段");
		} finally {
			destroy();
		}
	});

	it("moveTopLevelBlock 原子重排任意位置并支持单步撤销", () => {
		const { editor, destroy } = createTestEditor("<p>A</p><p>B</p><p>C</p>");
		try {
			// A 拖到末尾（slot 3）→ [B, C, A]
			expect(moveTopLevelBlock(editor, 0, 3)).toBe(true);
			expect([0, 1, 2].map((i) => editor.state.doc.child(i).textContent)).toEqual([
				"B",
				"C",
				"A",
			]);

			// A 从末尾拖回首位（slot 0）→ [A, B, C]
			expect(moveTopLevelBlock(editor, 2, 0)).toBe(true);
			expect([0, 1, 2].map((i) => editor.state.doc.child(i).textContent)).toEqual([
				"A",
				"B",
				"C",
			]);

			// 拖回原位（slot 0 或 1）不发事务
			expect(moveTopLevelBlock(editor, 0, 0)).toBe(false);
			expect(moveTopLevelBlock(editor, 0, 1)).toBe(false);

			// 单步撤销回到 [B, C, A]
			editor.commands.undo();
			expect([0, 1, 2].map((i) => editor.state.doc.child(i).textContent)).toEqual([
				"B",
				"C",
				"A",
			]);
		} finally {
			destroy();
		}
	});

	it("点击 + 在当前块下方插入带 / 的新段落以唤起斜杠菜单", async () => {
		const user = userEvent.setup();
		const { editor, wrapper, destroy } = createTestEditor("<p>首段</p>");
		const block: HoveredBlock = {
			index: 0,
			top: 0,
			element: editor.view.dom.children[0] as HTMLElement,
		};

		try {
			render(
				<EditorBlockGutter
					editor={editor}
					wrapper={wrapper}
					block={block}
					menuOpen={false}
					onMenuOpenChange={vi.fn()}
					onClear={vi.fn()}
				/>,
			);

			await user.click(screen.getByRole("button", { name: "在下方插入" }));
			expect(editor.state.doc.childCount).toBe(2);
			expect(editor.state.doc.child(1).textContent).toBe("/");
		} finally {
			destroy();
		}
	});
});

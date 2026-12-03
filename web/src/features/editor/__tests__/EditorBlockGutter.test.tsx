import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EditorBlockGutter, type HoveredBlock } from "../ui/EditorBlockGutter";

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

	it("支持复制一份、上移、下移、转为标题与删除（含撤销）", async () => {
		const user = userEvent.setup();
		const { editor, destroy } = createTestEditor("<p>第一段</p><p>第二段</p>");
		const el = editor.view.dom.children[0] as HTMLElement;
		const block: HoveredBlock = { index: 0, top: 0, element: el };
		const onClear = vi.fn();

		try {
			const { rerender } = render(
				<EditorBlockGutter
					editor={editor}
					block={block}
					menuOpen
					onMenuOpenChange={vi.fn()}
					onClear={onClear}
				/>,
			);

			// 转为标题 H2
			await user.click(screen.getByRole("menuitem", { name: "标题" }));
			expect(editor.getHTML()).toContain("<h2>第一段</h2>");

			// 复制一份
			rerender(
				<EditorBlockGutter
					editor={editor}
					block={block}
					menuOpen
					onMenuOpenChange={vi.fn()}
					onClear={onClear}
				/>,
			);
			await user.click(screen.getByRole("menuitem", { name: "复制一份" }));
			expect(editor.state.doc.childCount).toBe(3);

			// 下移第 0 块（应与第 1 块交换位置）
			rerender(
				<EditorBlockGutter
					editor={editor}
					block={{
						index: 1,
						top: 32,
						element: editor.view.dom.children[1] as HTMLElement,
					}}
					menuOpen
					onMenuOpenChange={vi.fn()}
					onClear={onClear}
				/>,
			);
			await user.click(screen.getByRole("menuitem", { name: "下移" }));
			expect(editor.state.doc.child(1).textContent).toBe("第二段");
			expect(editor.state.doc.child(2).textContent).toBe("第一段");

			// 删除第 1 块（「第二段」）
			rerender(
				<EditorBlockGutter
					editor={editor}
					block={{
						index: 1,
						top: 32,
						element: editor.view.dom.children[1] as HTMLElement,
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

	it("点击 + 在当前块下方插入带 / 的新段落以唤起斜杠菜单", async () => {
		const user = userEvent.setup();
		const { editor, destroy } = createTestEditor("<p>首段</p>");
		const block: HoveredBlock = {
			index: 0,
			top: 0,
			element: editor.view.dom.children[0] as HTMLElement,
		};

		try {
			render(
				<EditorBlockGutter
					editor={editor}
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

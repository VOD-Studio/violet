/**
 * EditorBlockGutter - 画布模式下的块级悬浮操作槽（+ 在下方插入 / ⋮⋮ 块操作菜单）。
 *
 * 仅作用于文档顶层块（段落、标题、引用、代码块、表格、图片等），
 * 所有变更均通过单步 ProseMirror 事务提交，保证 Cmd/Ctrl+Z 撤销语义完整。
 */
import type { Editor } from "@tiptap/react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	iconProps,
} from "@violet/ui";
import {
	ArrowDown,
	ArrowUp,
	Copy,
	GripVertical,
	Heading2,
	Heading3,
	Pilcrow,
	Plus,
	Quote,
	Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

export interface HoveredBlock {
	/** 顶层块在 doc 中的序号。 */
	index: number;
	/** 相对包装容器顶部的像素偏移（对齐块首行视觉中线）。 */
	top: number;
	/** 对应的顶层 DOM 节点，用于在打开块菜单时加柔和底色高亮。 */
	element: HTMLElement;
}

/** 根据指针纵坐标查找当前悬停的顶层块及其定位信息。 */
export function resolveHoveredBlock(
	editor: Editor,
	clientY: number,
	wrapper: HTMLElement,
): HoveredBlock | null {
	if (editor.isDestroyed) return null;
	const wrapperRect = wrapper.getBoundingClientRect();
	const doc = editor.state.doc;
	let offset = 0;
	for (let index = 0; index < doc.childCount; index++) {
		const child = doc.child(index);
		const rawDom = editor.view.nodeDOM(offset);
		const fallbackDom = editor.view.dom.children[index];
		const element =
			rawDom instanceof HTMLElement
				? rawDom
				: fallbackDom instanceof HTMLElement
					? fallbackDom
					: null;
		offset += child.nodeSize;
		if (!element) continue;
		const rect = element.getBoundingClientRect();
		if (clientY >= rect.top - 6 && clientY <= rect.bottom + 6) {
			const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 32;
			const top = Math.round(
				rect.top - wrapperRect.top + Math.min(lineHeight, rect.height) / 2 - 14,
			);
			return { index, top, element };
		}
	}
	return null;
}

function getBlockAt(editor: Editor, index: number) {
	const doc = editor.state.doc;
	if (index < 0 || index >= doc.childCount) return null;
	let offset = 0;
	for (let i = 0; i < index; i++) {
		offset += doc.child(i).nodeSize;
	}
	const node = doc.child(index);
	return { node, offset, index, total: doc.childCount };
}

export interface EditorBlockGutterProps {
	editor: Editor;
	block: HoveredBlock | null;
	menuOpen: boolean;
	onMenuOpenChange: (open: boolean) => void;
	onClear: () => void;
}

export function EditorBlockGutter({
	editor,
	block,
	menuOpen,
	onMenuOpenChange,
	onClear,
}: EditorBlockGutterProps) {
	const [, setTick] = useState(0);

	// 打开块操作菜单时为目标块添加柔和底色高亮，关闭后立即清理
	useEffect(() => {
		if (!menuOpen || !block?.element) return;
		const el = block.element;
		el.classList.add("editor-block-active");
		return () => {
			el.classList.remove("editor-block-active");
		};
	}, [menuOpen, block]);

	if (!block || editor.isDestroyed) return null;

	const current = getBlockAt(editor, block.index);
	if (!current) return null;

	const canConvert = current.node.isTextblock || current.node.type.name === "blockquote";
	const canMoveUp = current.index > 0;
	const canMoveDown = current.index < current.total - 1;

	const handleInsertBelow = () => {
		const fresh = getBlockAt(editor, block.index);
		if (!fresh) return;
		const insertPos = fresh.offset + fresh.node.nodeSize;
		onMenuOpenChange(false);
		onClear();
		editor
			.chain()
			.focus()
			.insertContentAt(insertPos, {
				type: "paragraph",
				content: [{ type: "text", text: "/" }],
			})
			.setTextSelection(insertPos + 2)
			.run();
	};

	const convertTo = (kind: "paragraph" | "h2" | "h3" | "blockquote") => {
		const fresh = getBlockAt(editor, block.index);
		if (!fresh) return;
		const innerPos = Math.min(fresh.offset + 1, editor.state.doc.content.size);
		const chain = editor.chain().focus().setTextSelection(innerPos);
		if (kind === "paragraph") {
			if (fresh.node.type.name === "blockquote") {
				chain.lift("blockquote").setParagraph().run();
			} else {
				chain.setParagraph().run();
			}
		} else if (kind === "h2") {
			if (fresh.node.type.name === "blockquote") {
				chain.lift("blockquote").setHeading({ level: 2 }).run();
			} else {
				chain.setHeading({ level: 2 }).run();
			}
		} else if (kind === "h3") {
			if (fresh.node.type.name === "blockquote") {
				chain.lift("blockquote").setHeading({ level: 3 }).run();
			} else {
				chain.setHeading({ level: 3 }).run();
			}
		} else if (kind === "blockquote") {
			chain.toggleBlockquote().run();
		}
		onMenuOpenChange(false);
		onClear();
	};

	const handleDuplicate = () => {
		const fresh = getBlockAt(editor, block.index);
		if (!fresh) return;
		const copy = fresh.node.copy(fresh.node.content);
		const tr = editor.state.tr.insert(fresh.offset + fresh.node.nodeSize, copy);
		editor.view.dispatch(tr);
		editor.commands.focus();
		onMenuOpenChange(false);
		onClear();
	};

	const handleMove = (direction: -1 | 1) => {
		const fresh = getBlockAt(editor, block.index);
		if (!fresh) return;
		const targetIndex = fresh.index + direction;
		const sibling = getBlockAt(editor, targetIndex);
		if (!sibling) return;
		const from = Math.min(fresh.offset, sibling.offset);
		const to = Math.max(
			fresh.offset + fresh.node.nodeSize,
			sibling.offset + sibling.node.nodeSize,
		);
		const replacement =
			direction === -1 ? [fresh.node, sibling.node] : [sibling.node, fresh.node];
		const tr = editor.state.tr.replaceWith(from, to, replacement);
		editor.view.dispatch(tr);
		setTick((n) => n + 1);
		onMenuOpenChange(false);
		onClear();
	};

	const handleDelete = () => {
		const fresh = getBlockAt(editor, block.index);
		if (!fresh) return;
		const tr =
			fresh.total <= 1
				? editor.state.tr.replaceWith(
						fresh.offset,
						fresh.offset + fresh.node.nodeSize,
						editor.state.schema.nodes.paragraph.create(),
					)
				: editor.state.tr.delete(fresh.offset, fresh.offset + fresh.node.nodeSize);
		editor.view.dispatch(tr);
		onMenuOpenChange(false);
		onClear();
		toast.success("已删除这一块", {
			action: {
				label: "撤销",
				onClick: () => {
					editor.commands.undo();
				},
			},
		});
	};

	return (
		<div
			data-testid="editor-block-gutter"
			style={{ top: block.top }}
			className="absolute -left-14 z-10 hidden w-16 items-center gap-0.5 pr-2 md:flex"
		>
			<button
				type="button"
				aria-label="在下方插入"
				onMouseDown={(e) => e.preventDefault()}
				onClick={handleInsertBelow}
				className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
			>
				<Plus {...iconProps(16)} />
			</button>

			<DropdownMenu open={menuOpen} onOpenChange={onMenuOpenChange}>
				<DropdownMenuTrigger asChild>
					<button
						type="button"
						aria-label="块操作"
						className="inline-flex size-7 cursor-grab items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-[state=open]:bg-muted data-[state=open]:text-foreground"
					>
						<GripVertical {...iconProps(16)} />
					</button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" sideOffset={6} className="w-48">
					<DropdownMenuLabel>转为</DropdownMenuLabel>
					<DropdownMenuItem
						disabled={!canConvert}
						onSelect={() => convertTo("paragraph")}
					>
						<Pilcrow {...iconProps(14)} />
						正文
					</DropdownMenuItem>
					<DropdownMenuItem disabled={!canConvert} onSelect={() => convertTo("h2")}>
						<Heading2 {...iconProps(14)} />
						标题
					</DropdownMenuItem>
					<DropdownMenuItem disabled={!canConvert} onSelect={() => convertTo("h3")}>
						<Heading3 {...iconProps(14)} />
						小标题
					</DropdownMenuItem>
					<DropdownMenuItem
						disabled={!canConvert}
						onSelect={() => convertTo("blockquote")}
					>
						<Quote {...iconProps(14)} />
						引用
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem onSelect={handleDuplicate}>
						<Copy {...iconProps(14)} />
						复制一份
					</DropdownMenuItem>
					<DropdownMenuItem disabled={!canMoveUp} onSelect={() => handleMove(-1)}>
						<ArrowUp {...iconProps(14)} />
						上移
					</DropdownMenuItem>
					<DropdownMenuItem disabled={!canMoveDown} onSelect={() => handleMove(1)}>
						<ArrowDown {...iconProps(14)} />
						下移
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem variant="destructive" onSelect={handleDelete}>
						<Trash2 {...iconProps(14)} />
						删除
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}

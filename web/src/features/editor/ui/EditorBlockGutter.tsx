/**
 * EditorBlockGutter - 画布模式下的块级悬浮操作槽（+ 在下方插入 / ⋮⋮ 拖动排序或点击开菜单）。
 *
 * 仅作用于文档顶层块（段落、标题、引用、代码块、表格、图片等）：
 * - 按住 ⋮⋮ 上下拖动直接重排顶层块，并显示落点指示线；
 * - 轻点（移动 < 5px）或键盘回车/空格打开块操作菜单（转为、复制一份、删除）；
 * 所有变更均通过单步 ProseMirror 事务提交，保证 Cmd/Ctrl+Z 撤销语义完整。
 */
import { closeHistory } from "@tiptap/pm/history";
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
import { Copy, GripVertical, Heading2, Heading3, Pilcrow, Plus, Quote, Trash2 } from "lucide-react";
import {
	type KeyboardEvent,
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useState,
} from "react";
import { toast } from "sonner";

const DRAG_THRESHOLD_PX = 5;

export interface HoveredBlock {
	/** 顶层块在 doc 中的序号。 */
	index: number;
	/** 相对包装容器顶部的像素偏移（对齐块首行视觉中线）。 */
	top: number;
	/** 对应的顶层 DOM 节点，用于在打开块菜单或拖动时高亮。 */
	element: HTMLElement;
}

interface DropTarget {
	/** 插入槽位（0..doc.childCount，表示插入到该下标之前）。 */
	slot: number;
	/** 相对包装容器顶部的落点线纵坐标。 */
	lineTop: number;
}

function getBlockElement(editor: Editor, index: number, offset: number): HTMLElement | null {
	const rawDom = editor.view.nodeDOM(offset);
	if (rawDom instanceof HTMLElement) return rawDom;
	const fallback = editor.view.dom.children[index];
	return fallback instanceof HTMLElement ? fallback : null;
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
		const element = getBlockElement(editor, index, offset);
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

/** 计算拖动过程中距离指针最近的顶层块间隙槽位与指示线位置。 */
function resolveDropTarget(
	editor: Editor,
	clientY: number,
	wrapper: HTMLElement,
): DropTarget | null {
	if (editor.isDestroyed) return null;
	const wrapperRect = wrapper.getBoundingClientRect();
	const doc = editor.state.doc;
	if (doc.childCount === 0) return null;

	let offset = 0;
	let lastBottom = 0;
	for (let index = 0; index < doc.childCount; index++) {
		const child = doc.child(index);
		const element = getBlockElement(editor, index, offset);
		offset += child.nodeSize;
		if (!element) continue;
		const rect = element.getBoundingClientRect();
		const midY = rect.top + rect.height / 2;
		if (clientY < midY) {
			return { slot: index, lineTop: Math.round(rect.top - wrapperRect.top - 2) };
		}
		lastBottom = rect.bottom - wrapperRect.top;
	}
	return { slot: doc.childCount, lineTop: Math.round(lastBottom + 2) };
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

/** 将顶层块 `fromIndex` 原子移动到插入槽位 `toSlot`（0..doc.childCount）。 */
export function moveTopLevelBlock(editor: Editor, fromIndex: number, toSlot: number): boolean {
	if (editor.isDestroyed) return false;
	const doc = editor.state.doc;
	if (fromIndex < 0 || fromIndex >= doc.childCount) return false;
	if (toSlot < 0 || toSlot > doc.childCount) return false;
	if (toSlot === fromIndex || toSlot === fromIndex + 1) return false;

	let fromOffset = 0;
	for (let i = 0; i < fromIndex; i++) {
		fromOffset += doc.child(i).nodeSize;
	}
	const sourceNode = doc.child(fromIndex);

	let targetOffset = 0;
	for (let i = 0; i < toSlot; i++) {
		targetOffset += doc.child(i).nodeSize;
	}

	const tr = closeHistory(editor.state.tr.delete(fromOffset, fromOffset + sourceNode.nodeSize));
	const mappedPos = tr.mapping.map(targetOffset);
	tr.insert(mappedPos, sourceNode);
	editor.view.dispatch(tr);
	return true;
}

export interface EditorBlockGutterProps {
	editor: Editor;
	wrapper: HTMLElement | null;
	block: HoveredBlock | null;
	menuOpen: boolean;
	onMenuOpenChange: (open: boolean) => void;
	onDraggingChange?: (dragging: boolean) => void;
	onClear: () => void;
}

export function EditorBlockGutter({
	editor,
	wrapper,
	block,
	menuOpen,
	onMenuOpenChange,
	onDraggingChange,
	onClear,
}: EditorBlockGutterProps) {
	const [dragging, setDragging] = useState(false);
	const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

	// 打开块菜单或拖动过程中，为目标块添加柔和底色高亮，结束立即清理
	useEffect(() => {
		if ((!menuOpen && !dragging) || !block?.element) return;
		const el = block.element;
		const cls = dragging ? "editor-block-dragging" : "editor-block-active";
		el.classList.add(cls);
		return () => {
			el.classList.remove(cls);
		};
	}, [menuOpen, dragging, block]);

	if (!block || editor.isDestroyed) return null;

	const current = getBlockAt(editor, block.index);
	if (!current) return null;

	const canConvert = current.node.isTextblock || current.node.type.name === "blockquote";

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

	const handleGripPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
		if (e.button !== 0) return;
		// 阻止 Radix 默认在 pointerdown 立即弹菜单，由移动距离区分「拖动排序」与「点击开菜单」
		e.preventDefault();
		const startX = e.clientX;
		const startY = e.clientY;
		const sourceIndex = block.index;
		let isDragging = false;
		let latestDrop: DropTarget | null = null;

		const cleanupListeners = () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onCancel);
			document.body.style.cursor = "";
			setDragging(false);
			setDropTarget(null);
			onDraggingChange?.(false);
		};

		const onMove = (ev: PointerEvent) => {
			if (!isDragging) {
				if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD_PX) {
					return;
				}
				isDragging = true;
				onMenuOpenChange(false);
				setDragging(true);
				onDraggingChange?.(true);
				document.body.style.cursor = "grabbing";
			}
			if (!wrapper) return;
			const next = resolveDropTarget(editor, ev.clientY, wrapper);
			latestDrop = next;
			setDropTarget(next);
		};

		const onUp = () => {
			const moved = isDragging;
			const target = latestDrop;
			cleanupListeners();
			if (!moved) {
				onMenuOpenChange(!menuOpen);
				return;
			}
			if (target) {
				moveTopLevelBlock(editor, sourceIndex, target.slot);
			}
			onClear();
		};

		const onCancel = () => {
			cleanupListeners();
		};

		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onCancel);
	};

	const handleGripKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			onMenuOpenChange(!menuOpen);
		}
	};

	return (
		<>
			{dragging && dropTarget ? (
				<div
					data-testid="editor-block-drop-line"
					aria-hidden="true"
					style={{ top: dropTarget.lineTop }}
					className="pointer-events-none absolute right-2 left-2 z-20 h-0.5 rounded-full bg-primary"
				/>
			) : null}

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
							title="拖动排序，点击打开块操作"
							onPointerDown={handleGripPointerDown}
							onKeyDown={handleGripKeyDown}
							className="inline-flex size-7 cursor-grab items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing data-[state=open]:bg-muted data-[state=open]:text-foreground"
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
						<DropdownMenuItem variant="destructive" onSelect={handleDelete}>
							<Trash2 {...iconProps(14)} />
							删除
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		</>
	);
}

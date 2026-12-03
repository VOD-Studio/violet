/**
 * EditorBlockGutter - 画布模式下的块级悬浮操作槽（+ 在下方插入 / ⋮⋮ 拖动排序或点击开菜单）。
 *
 * 仅作用于文档顶层块（段落、标题、引用、代码块、表格、图片等）：
 * - 按住 ⋮⋮ 上下拖动直接重排顶层块：显示跟随指针的浮动预览卡、源块占位虚框、精确落在块间隙中线的落点指示条与边缘自动滚动；
 * - 轻点（移动 < 5px）或键盘回车/空格打开块操作菜单（转为、复制一份、删除）；
 * - 按 Esc 取消当前拖拽，所有落位变更通过 closeHistory 单步 ProseMirror 事务提交。
 */

import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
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
	useRef,
	useState,
} from "react";
import { toast } from "sonner";

const DRAG_THRESHOLD_PX = 5;
const AUTO_SCROLL_EDGE_PX = 64;
const AUTO_SCROLL_MAX_SPEED = 14;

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
	/** 相对包装容器顶部的落点线纵坐标（落在相邻两块间隙正中）。 */
	lineTop: number;
}

interface ActiveDrag {
	sourceIndex: number;
	sourceElement: HTMLElement;
	kindLabel: string;
	previewText: string;
	clientX: number;
	clientY: number;
	dropTarget: DropTarget | null;
}

function describeBlock(node: ProseMirrorNode): { kindLabel: string; previewText: string } {
	const name = node.type.name;
	let kindLabel = "段落";
	if (name === "heading") {
		const level = Number(node.attrs?.level ?? 2);
		kindLabel = `H${level}`;
	} else if (name === "blockquote") {
		kindLabel = node.attrs?.alertType ? "提示框" : "引用";
	} else if (name === "codeBlock") {
		kindLabel = "代码块";
	} else if (name === "table") {
		kindLabel = "表格";
	} else if (name === "bulletList" || name === "orderedList" || name === "taskList") {
		kindLabel = "列表";
	} else if (name === "image") {
		kindLabel = "图片";
	} else if (name === "horizontalRule") {
		kindLabel = "分割线";
	} else if (name === "diagramBlock") {
		kindLabel = "图表";
	} else if (name === "details") {
		kindLabel = "折叠块";
	}
	const raw = node.textContent.replace(/\s+/g, " ").trim();
	const previewText = raw ? (raw.length > 36 ? `${raw.slice(0, 36)}…` : raw) : kindLabel;
	return { kindLabel, previewText };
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
		if (clientY >= rect.top - 8 && clientY <= rect.bottom + 8) {
			const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 32;
			const top = Math.round(
				rect.top - wrapperRect.top + Math.min(lineHeight, rect.height) / 2 - 14,
			);
			return { index, top, element };
		}
	}
	return null;
}

/** 计算拖动过程中距离指针最近的顶层块间隙槽位与指示线中点纵坐标。 */
function resolveDropTarget(
	editor: Editor,
	clientY: number,
	wrapper: HTMLElement,
): DropTarget | null {
	if (editor.isDestroyed) return null;
	const wrapperRect = wrapper.getBoundingClientRect();
	const doc = editor.state.doc;
	if (doc.childCount === 0) return null;

	const items: { index: number; rect: DOMRect }[] = [];
	let offset = 0;
	for (let index = 0; index < doc.childCount; index++) {
		const child = doc.child(index);
		const element = getBlockElement(editor, index, offset);
		offset += child.nodeSize;
		if (element) {
			items.push({ index, rect: element.getBoundingClientRect() });
		}
	}
	if (items.length === 0) return null;

	for (let i = 0; i < items.length; i++) {
		const { index, rect } = items[i];
		const midY = rect.top + rect.height / 2;
		if (clientY < midY) {
			const lineY =
				i === 0
					? rect.top - wrapperRect.top - 4
					: (items[i - 1].rect.bottom + rect.top) / 2 - wrapperRect.top;
			return { slot: index, lineTop: Math.round(lineY) };
		}
	}
	const last = items[items.length - 1];
	return {
		slot: doc.childCount,
		lineTop: Math.round(last.rect.bottom - wrapperRect.top + 4),
	};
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
	/** 滚动容器，用于拖拽接近上下边缘时自动平滑滚动。 */
	scrollTarget?: HTMLElement | null;
	block: HoveredBlock | null;
	menuOpen: boolean;
	onMenuOpenChange: (open: boolean) => void;
	/** 按下或拖拽手柄期间通知外层锁定悬停块，防止指针滑出左缘导致手柄卸载。 */
	onInteractionLockChange?: (locked: boolean) => void;
	onClear: () => void;
}

export function EditorBlockGutter({
	editor,
	wrapper,
	scrollTarget,
	block,
	menuOpen,
	onMenuOpenChange,
	onInteractionLockChange,
	onClear,
}: EditorBlockGutterProps) {
	const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
	const cleanupRef = useRef<(() => void) | null>(null);

	// 组件卸载时兜底清理全局拖拽监听与 body 光标/选区样式，绝不遗留小手光标
	useEffect(() => {
		return () => {
			cleanupRef.current?.();
		};
	}, []);

	// 打开块菜单时为目标块添加柔和底色高亮
	useEffect(() => {
		if (!menuOpen || activeDrag || !block?.element) return;
		const el = block.element;
		el.classList.add("editor-block-active");
		return () => {
			el.classList.remove("editor-block-active");
		};
	}, [menuOpen, activeDrag, block]);

	// 拖拽中为源块添加半透明虚线占位态
	useEffect(() => {
		if (!activeDrag?.sourceElement) return;
		const el = activeDrag.sourceElement;
		el.classList.add("editor-block-dragging");
		return () => {
			el.classList.remove("editor-block-dragging");
		};
	}, [activeDrag?.sourceElement]);

	if (editor.isDestroyed) return null;
	if (!block && !activeDrag) return null;

	const current = block ? getBlockAt(editor, block.index) : null;
	const canConvert = current
		? current.node.isTextblock || current.node.type.name === "blockquote"
		: false;

	const handleInsertBelow = () => {
		if (!block) return;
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
		if (!block) return;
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
		if (!block) return;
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
		if (!block) return;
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
		if (e.button !== 0 || !block) return;
		const fresh = getBlockAt(editor, block.index);
		if (!fresh) return;

		// 阻止 Radix 默认在 pointerdown 立即弹菜单，同时立即锁定悬停块防止指针越过左缘卸载手柄
		e.preventDefault();
		e.stopPropagation();
		onInteractionLockChange?.(true);

		const startX = e.clientX;
		const startY = e.clientY;
		const sourceIndex = block.index;
		const sourceElement = block.element;
		const { kindLabel, previewText } = describeBlock(fresh.node);

		let isDragging = false;
		let latestX = startX;
		let latestY = startY;
		let latestDrop: DropTarget | null = null;
		let scrollRaf = 0;

		const stopAutoScroll = () => {
			if (scrollRaf) {
				cancelAnimationFrame(scrollRaf);
				scrollRaf = 0;
			}
		};

		const cleanupListeners = () => {
			stopAutoScroll();
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onCancel);
			window.removeEventListener("keydown", onKeyDown);
			document.body.style.cursor = "";
			document.body.style.userSelect = "";
			setActiveDrag(null);
			onInteractionLockChange?.(false);
			cleanupRef.current = null;
		};

		const updateDrop = (clientX: number, clientY: number) => {
			latestX = clientX;
			latestY = clientY;
			const nextDrop = wrapper ? resolveDropTarget(editor, clientY, wrapper) : null;
			latestDrop = nextDrop;
			setActiveDrag({
				sourceIndex,
				sourceElement,
				kindLabel,
				previewText,
				clientX,
				clientY,
				dropTarget: nextDrop,
			});
		};

		const stepAutoScroll = () => {
			if (!isDragging || !scrollTarget) {
				scrollRaf = 0;
				return;
			}
			const rect = scrollTarget.getBoundingClientRect();
			let delta = 0;
			if (latestY < rect.top + AUTO_SCROLL_EDGE_PX) {
				const ratio = Math.min(
					1,
					(rect.top + AUTO_SCROLL_EDGE_PX - latestY) / AUTO_SCROLL_EDGE_PX,
				);
				delta = -Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED);
			} else if (latestY > rect.bottom - AUTO_SCROLL_EDGE_PX) {
				const ratio = Math.min(
					1,
					(latestY - (rect.bottom - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX,
				);
				delta = Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED);
			}
			if (delta !== 0) {
				const before = scrollTarget.scrollTop;
				scrollTarget.scrollTop += delta;
				if (scrollTarget.scrollTop !== before) {
					updateDrop(latestX, latestY);
				}
			}
			scrollRaf = requestAnimationFrame(stepAutoScroll);
		};

		const onMove = (ev: PointerEvent) => {
			if (!isDragging) {
				if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD_PX) {
					return;
				}
				isDragging = true;
				onMenuOpenChange(false);
				document.body.style.cursor = "grabbing";
				document.body.style.userSelect = "none";
				if (scrollTarget && !scrollRaf) {
					scrollRaf = requestAnimationFrame(stepAutoScroll);
				}
			}
			updateDrop(ev.clientX, ev.clientY);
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
			onClear();
		};

		const onKeyDown = (ev: globalThis.KeyboardEvent) => {
			if (ev.key === "Escape") {
				ev.preventDefault();
				cleanupListeners();
			}
		};

		cleanupRef.current = cleanupListeners;
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onCancel);
		window.addEventListener("keydown", onKeyDown);
	};

	const handleGripKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			onMenuOpenChange(!menuOpen);
		}
	};

	const showDropLine =
		activeDrag?.dropTarget != null &&
		activeDrag.dropTarget.slot !== activeDrag.sourceIndex &&
		activeDrag.dropTarget.slot !== activeDrag.sourceIndex + 1;

	return (
		<>
			{showDropLine && activeDrag?.dropTarget ? (
				<div
					data-testid="editor-block-drop-line"
					aria-hidden="true"
					style={{ top: activeDrag.dropTarget.lineTop }}
					className="pointer-events-none absolute right-2 left-2 z-20 flex items-center"
				>
					<span className="-ml-1 size-2 shrink-0 rounded-full border-2 border-primary bg-card" />
					<span className="h-0.5 flex-1 rounded-full bg-primary" />
				</div>
			) : null}

			{activeDrag ? (
				<div
					data-testid="editor-block-drag-ghost"
					aria-hidden="true"
					style={{
						transform: `translate3d(${activeDrag.clientX + 14}px, ${activeDrag.clientY - 18}px, 0)`,
					}}
					className="pointer-events-none fixed top-0 left-0 z-50 flex max-w-72 items-center gap-2 rounded-xl border border-edge-hairline bg-card/95 px-3 py-2 text-xs text-foreground shadow-lg backdrop-blur-xs"
				>
					<GripVertical {...iconProps(14, "shrink-0 text-muted-foreground")} />
					<span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
						{activeDrag.kindLabel}
					</span>
					<span className="truncate font-medium">{activeDrag.previewText}</span>
				</div>
			) : null}

			{block && current ? (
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
								title="按住拖动排序，轻点打开块操作"
								onPointerDown={handleGripPointerDown}
								onClick={(e) => e.preventDefault()}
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
							<DropdownMenuItem
								disabled={!canConvert}
								onSelect={() => convertTo("h2")}
							>
								<Heading2 {...iconProps(14)} />
								标题
							</DropdownMenuItem>
							<DropdownMenuItem
								disabled={!canConvert}
								onSelect={() => convertTo("h3")}
							>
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
			) : null}
		</>
	);
}

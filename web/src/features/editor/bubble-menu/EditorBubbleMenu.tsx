/**
 * EditorBubbleMenu - 选中文本浮出的迷你工具栏
 *
 * 选中任意文本时出现，提供最常用的快速格式化：粗体 / 斜体 / 行内代码 / 链接。
 * 基于 Tiptap BubbleMenu，自动跟随选区定位。
 */

import type { Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { Button, iconProps } from "@violet/ui";
import { cn } from "cn";
import {
	Bold,
	Code,
	Heading2,
	Heading3,
	Italic,
	Link as LinkIcon,
	Quote,
	Strikethrough,
} from "lucide-react";
import type { MouseEvent } from "react";

import { shouldShowBubbleMenu } from "./should-show";

interface EditorBubbleMenuProps {
	editor: Editor;
	/** 编辑器内部滚动容器，用于 BubbleMenu 监听滚动并更新位置 */
	scrollTarget?: HTMLElement | Window;
	/** 链接插入回调（由父组件打开输入弹窗） */
	onInsertLink: () => void;
}

/** 阻止 mousedown 让编辑器失焦（同 EditorToolbar 的 keepFocus） */
function keepFocus(e: MouseEvent) {
	e.preventDefault();
}

export function EditorBubbleMenu({ editor, scrollTarget, onInsertLink }: EditorBubbleMenuProps) {
	return (
		<BubbleMenu
			editor={editor}
			// updateDelay：选区变化后延迟定位，等编辑器布局稳定再测量，
			// 修复首次选中位置偏移（首次 rect 未稳定导致 Floating UI 计算错位）
			updateDelay={60}
			// resizeDelay：滚动/resize 时立即更新位置，避免菜单跟随延迟
			resizeDelay={0}
			// 显示条件抽为 should-show.ts（可测）：仅文本选区显示，
			// 空选区/代码块/全选/节点选中（公式、图片）均不显示
			shouldShow={({ editor: e, state, from, to }) =>
				shouldShowBubbleMenu({ editor: e, state, from, to })
			}
			options={{
				placement: "top",
				offset: 8,
				// 顶部空间不足时翻转到下方
				flip: true,
				// padding 让翻转阈值提前触发，避免菜单顶部贴着容器上边缘被工具栏遮挡
				// flip: { padding: 48 },
				// shift：贴边时水平偏移，避免浮窗溢出视口
				shift: true,
				// scrollTarget：监听编辑器内部滚动容器，否则默认只监听 window，
				// 导致自定义 overflow-y-auto 容器内滚动时菜单不跟随。
				scrollTarget,
			}}
			className="z-50 flex items-center gap-0.5 rounded-lg border border-edge-hairline bg-popover p-1 shadow-lg"
			// BubbleMenu 自身点击不应收起选区
			onMouseDown={keepFocus}
		>
			<Button
				iconOnly
				variant="ghost"
				size="sm"
				onClick={() => editor.chain().focus().toggleBold().run()}
				aria-label="加粗"
				aria-pressed={editor.isActive("bold")}
				className={cn(editor.isActive("bold") && "bg-primary text-primary-foreground")}
			>
				<Bold {...iconProps(14)} />
			</Button>
			<Button
				iconOnly
				variant="ghost"
				size="sm"
				onClick={() => editor.chain().focus().toggleItalic().run()}
				aria-label="斜体"
				aria-pressed={editor.isActive("italic")}
				className={cn(editor.isActive("italic") && "bg-primary text-primary-foreground")}
			>
				<Italic {...iconProps(14)} />
			</Button>
			<Button
				iconOnly
				variant="ghost"
				size="sm"
				onClick={() => editor.chain().focus().toggleStrike().run()}
				aria-label="删除线"
				aria-pressed={editor.isActive("strike")}
				className={cn(editor.isActive("strike") && "bg-primary text-primary-foreground")}
			>
				<Strikethrough {...iconProps(14)} />
			</Button>
			<Button
				iconOnly
				variant="ghost"
				size="sm"
				onClick={() => editor.chain().focus().toggleCode().run()}
				aria-label="行内代码"
				aria-pressed={editor.isActive("code")}
				className={cn(editor.isActive("code") && "bg-primary text-primary-foreground")}
			>
				<Code {...iconProps(14)} />
			</Button>
			<Button
				iconOnly
				variant="ghost"
				size="sm"
				onClick={onInsertLink}
				aria-label="插入链接"
				aria-pressed={editor.isActive("link")}
				className={cn(editor.isActive("link") && "bg-primary text-primary-foreground")}
			>
				<LinkIcon {...iconProps(14)} />
			</Button>
			<span aria-hidden="true" className="mx-0.5 h-4 w-px bg-border" />
			<Button
				iconOnly
				variant="ghost"
				size="sm"
				onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
				aria-label="标题 H2"
				aria-pressed={editor.isActive("heading", { level: 2 })}
				className={cn(
					editor.isActive("heading", { level: 2 }) &&
						"bg-primary text-primary-foreground",
				)}
			>
				<Heading2 {...iconProps(14)} />
			</Button>
			<Button
				iconOnly
				variant="ghost"
				size="sm"
				onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
				aria-label="小标题 H3"
				aria-pressed={editor.isActive("heading", { level: 3 })}
				className={cn(
					editor.isActive("heading", { level: 3 }) &&
						"bg-primary text-primary-foreground",
				)}
			>
				<Heading3 {...iconProps(14)} />
			</Button>
			<Button
				iconOnly
				variant="ghost"
				size="sm"
				onClick={() => editor.chain().focus().toggleBlockquote().run()}
				aria-label="引用"
				aria-pressed={editor.isActive("blockquote")}
				className={cn(
					editor.isActive("blockquote") && "bg-primary text-primary-foreground",
				)}
			>
				<Quote {...iconProps(14)} />
			</Button>
		</BubbleMenu>
	);
}

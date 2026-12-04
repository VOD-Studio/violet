/** HTML/Markdown 受控编辑器；源码输入、富文本与命令式取值共享当前文档。 */

import type { ArticleEmbedDefinition } from "@shared/ui/article-embeds";
import { EditorContent, useEditor } from "@tiptap/react";
import { Button, PromptDialog } from "@violet/ui";
import { cn } from "cn";
import { Code2, Download, FileUp } from "lucide-react";
import {
	forwardRef,
	useCallback,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
} from "react";

import { EditorBubbleMenu } from "./bubble-menu/EditorBubbleMenu";
import { useEditorHeadings } from "./hooks/useEditorHeadings";
import { useEditorUpload } from "./hooks/useEditorUpload";
import { useMarkdownSource } from "./hooks/useMarkdownSource";
import { useWordCount } from "./hooks/useWordCount";
import "../../shared/ui/article-blocks/article-blocks.css";
import "./styles.css";
import { buildEditorExtensions } from "./extensions";
import { resolveFeatures } from "./lib/features";
import { exportMarkdown, importMarkdownFile } from "./lib/markdown-utils";
import { SlashCommand } from "./slash-menu/SlashCommand";
import { buildEmbedSlashItems, buildSlashItems } from "./slash-menu/slash-items";
import { EditorToolbar } from "./toolbar/EditorToolbar";
import { TableToolbar } from "./toolbar/TableToolbar";
import type { ImportUrlOpts, RichTextEditorHandle, RichTextEditorProps } from "./types";
import { EditorBlockGutter, type HoveredBlock, resolveHoveredBlock } from "./ui/EditorBlockGutter";
import { EmbedInsertDialog } from "./ui/EmbedInsertDialog";
import { ImportUrlButton } from "./ui/ImportUrlButton";
import { MarkdownSourceEditor } from "./ui/MarkdownSourceEditor";

export const RichTextEditor = forwardRef<RichTextEditorHandle, RichTextEditorProps>(
	function RichTextEditor(
		{
			value,
			onChange,
			contentType = "html",
			disabledFeatures,
			placeholder,
			exportName = "article",
			onPickImage,
			onImportUrl,
			onImportUrlMeta,
			onImportUrlWarnings,
			onHeadingsChange,
			onWordCountChange,
			onSourceModeChange,
			appearance = "boxed",
			toolbarVisible,
			className,
			minHeight = 420,
			autoGrow,
			scrollTarget,
		},
		ref,
	) {
		const isCanvas = appearance === "canvas";
		const showToolbar = toolbarVisible ?? !isCanvas;
		// onPickImageRef 让 handlePickImage 始终引用最新回调，避免循环依赖
		const onPickImageRef = useRef(onPickImage);
		onPickImageRef.current = onPickImage;
		// 编辑器内部滚动容器，传给 BubbleMenu 作为 scrollTarget，
		// 使其在自定义 overflow 容器滚动时也能跟随选区更新位置
		const [scrollContainer, setScrollContainer] = useState<HTMLElement | null>(null);
		const features = useMemo(() => resolveFeatures(disabledFeatures), [disabledFeatures]);
		// Slash 菜单选中的文章嵌入，非 null 时打开它的选择弹层
		const [embedPick, setEmbedPick] = useState<ArticleEmbedDefinition | null>(null);
		// 画布模式下的块级悬浮操作槽状态（+ 插入 / ⋮⋮ 拖动排序与块操作菜单）
		const [hoveredBlock, setHoveredBlock] = useState<HoveredBlock | null>(null);
		const [blockMenuOpen, setBlockMenuOpen] = useState(false);
		// 用同步 ref 记录手柄按住/拖拽期，避免 pointerdown 后鼠标微移越过左缘触发 mouseleave 卸载手柄
		const blockInteractionLockedRef = useRef(false);
		const handleBlockInteractionLock = useCallback((locked: boolean) => {
			blockInteractionLockedRef.current = locked;
		}, []);

		const handlePickImage = useCallback(() => {
			if (onPickImageRef.current) {
				onPickImageRef.current();
				return;
			}
			// 默认：本地上传
			pickLocalFileRef.current?.();
		}, []);

		const editor = useEditor({
			extensions: [
				...buildEditorExtensions(placeholder, features).filter(
					(e) => e.name !== "slashCommand",
				),
				SlashCommand.configure({
					onPickImage: handlePickImage,
					items: (cb) => [
						...buildSlashItems(cb, features),
						...buildEmbedSlashItems(setEmbedPick),
					],
				}),
			],
			content: value,
			contentType,
			editorProps: {
				attributes: {
					class: cn(
						"prose prose-neutral dark:prose-invert max-w-none",
						"prose-headings:font-semibold prose-pre:bg-[hsl(240_10%_8%)]",
						"focus:outline-none",
					),
					style: `min-height: ${minHeight}px`,
				},
			},
		});
		const {
			sourceMode,
			sourceText,
			sourceEditorRef,
			pendingSourceLine,
			changeSource,
			toggleSourceMode,
			getMarkdown,
		} = useMarkdownSource({ editor, value, contentType, onChange, scrollContainer });

		const { pickLocalFile } = useEditorUpload(editor);
		const docWordCount = useWordCount(editor);
		const wordCount = sourceMode ? sourceText.replace(/\s+/g, "").length : docWordCount;
		const headings = useEditorHeadings(editor, sourceMode, sourceText);

		useEffect(() => {
			onWordCountChange?.(wordCount);
		}, [wordCount, onWordCountChange]);

		useEffect(() => {
			onHeadingsChange?.(headings);
		}, [headings, onHeadingsChange]);

		useEffect(() => {
			onSourceModeChange?.(sourceMode);
		}, [sourceMode, onSourceModeChange]);

		// 同步 ref，供稳定回调 handlePickImage 引用最新实例
		const pickLocalFileRef = useRef(pickLocalFile);
		pickLocalFileRef.current = pickLocalFile;

		const handleExport = useCallback(() => {
			if (editor) exportMarkdown(getMarkdown(), exportName);
		}, [editor, getMarkdown, exportName]);

		// 暴露命令式方法给父组件（插入图片、取值、标题定位、源码切换与导出）
		useImperativeHandle(
			ref,
			() => ({
				insertImages: (images) => {
					if (!editor) return;
					const chain = editor.chain().focus();
					images.forEach((img, i) => {
						if (i > 0) chain.createParagraphNear();
						chain.setImage({ src: img.src, alt: img.alt });
					});
					chain.run();
				},
				getHTML: () => editor?.getHTML() ?? "",
				getMarkdown,
				scrollToHeading: (index) => {
					const target = headings[index];
					if (!target) return;
					if (sourceMode) {
						sourceEditorRef.current?.scrollToLine(target.position);
						return;
					}
					if (!editor || editor.isDestroyed) return;
					const dom = editor.view.nodeDOM(target.position);
					if (dom instanceof HTMLElement) {
						dom.scrollIntoView({ behavior: "smooth", block: "center" });
					}
					const pos = Math.min(target.position + 1, editor.state.doc.content.size);
					editor.chain().focus().setTextSelection(pos).run();
				},
				toggleSourceMode,
				exportMarkdown: handleExport,
			}),
			[
				editor,
				getMarkdown,
				handleExport,
				headings,
				sourceMode,
				sourceEditorRef,
				toggleSourceMode,
			],
		);

		const importFileRef = useRef<HTMLInputElement>(null);
		const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
			const file = e.target.files?.[0];
			if (file && editor) {
				await importMarkdownFile(editor, file);
			}
			e.target.value = "";
		};

		// —— 链接插入弹窗（替代原生 window.prompt）——
		const [linkDialogOpen, setLinkDialogOpen] = useState(false);
		const [linkDefault, setLinkDefault] = useState("https://");
		const openLinkDialog = useCallback(() => {
			if (!editor) return;
			const prev = editor.getAttributes("link").href as string | undefined;
			setLinkDefault(prev ?? "https://");
			setLinkDialogOpen(true);
		}, [editor]);
		const handleLinkConfirm = (url: string) => {
			if (!editor) return;
			if (url.trim() === "") {
				editor.chain().focus().extendMarkRange("link").unsetLink().run();
				return;
			}
			editor.chain().focus().setLink({ href: url.trim() }).run();
		};

		const handleImportUrl = (url: string, options: ImportUrlOpts) => {
			if (!editor || !onImportUrl) return;
			void onImportUrl(url, options).then((result) => {
				if (!result) return;
				editor.commands.setContent(result.html, {
					contentType: "html",
					emitUpdate: true,
				});
				if (result.meta && onImportUrlMeta) {
					onImportUrlMeta(result.meta);
				}
				// warnings（如 AI 还原失败的公式数）透传给父级 toast
				if (result.warnings?.length && onImportUrlWarnings) {
					onImportUrlWarnings(result.warnings);
				}
			});
		};

		const handleCanvasMouseMove = useCallback(
			(e: React.MouseEvent<HTMLDivElement>) => {
				if (!isCanvas || !editor || blockMenuOpen || blockInteractionLockedRef.current)
					return;
				const hit = resolveHoveredBlock(editor, e.clientY, e.currentTarget);
				if (!hit) return;
				setHoveredBlock((prev) =>
					prev && prev.index === hit.index && prev.top === hit.top ? prev : hit,
				);
			},
			[isCanvas, editor, blockMenuOpen],
		);

		const handleCanvasMouseLeave = useCallback(() => {
			if (!blockMenuOpen && !blockInteractionLockedRef.current) setHoveredBlock(null);
		}, [blockMenuOpen]);

		const importControls = (
			<>
				{features.importFile ? (
					<>
						<Button
							type="button"
							size="sm"
							variant="ghost"
							title="导入 .md 文件"
							onClick={() => importFileRef.current?.click()}
						>
							<FileUp /> 从文件导入正文
						</Button>
						<input
							ref={importFileRef}
							type="file"
							accept=".md,.markdown,.txt"
							hidden
							onChange={handleImport}
						/>
					</>
				) : null}
				{onImportUrl ? <ImportUrlButton onConfirm={handleImportUrl} /> : null}
			</>
		);

		return (
			<div
				className={cn(
					"flex min-w-0 flex-col",
					isCanvas
						? "bg-transparent"
						: "overflow-hidden rounded-lg border border-edge-hairline bg-background",
					!autoGrow && "h-full",
					className,
				)}
			>
				{showToolbar ? (
					<div
						className={
							isCanvas
								? "mb-4 overflow-hidden rounded-xl border border-edge-hairline bg-muted/30"
								: undefined
						}
					>
						<EditorToolbar
							editor={editor}
							features={features}
							onPickImage={handlePickImage}
							onUploadImage={() => pickLocalFileRef.current?.()}
							onInsertLink={openLinkDialog}
						/>
						{isCanvas && (features.importFile || onImportUrl) ? (
							<div className="flex flex-wrap items-center gap-1 px-2 py-1">
								{importControls}
							</div>
						) : null}
					</div>
				) : null}
				{features.table && editor ? <TableToolbar editor={editor} /> : null}
				{sourceMode ? (
					<div
						className={
							isCanvas
								? "overflow-hidden rounded-xl border border-edge-hairline bg-background"
								: undefined
						}
					>
						<MarkdownSourceEditor
							ref={sourceEditorRef}
							value={sourceText}
							onChange={changeSource}
							minHeight={minHeight}
							initialScrollLine={pendingSourceLine}
						/>
					</div>
				) : (
					<div
						ref={setScrollContainer}
						onMouseMove={isCanvas ? handleCanvasMouseMove : undefined}
						onMouseLeave={isCanvas ? handleCanvasMouseLeave : undefined}
						className={cn(
							"relative min-w-0",
							isCanvas ? "px-2 py-1" : "px-4 py-3",
							!autoGrow && "flex-1 overflow-y-auto",
						)}
					>
						{isCanvas && editor ? (
							<EditorBlockGutter
								editor={editor}
								wrapper={scrollContainer}
								scrollTarget={autoGrow ? scrollTarget : scrollContainer}
								block={hoveredBlock}
								menuOpen={blockMenuOpen}
								onMenuOpenChange={setBlockMenuOpen}
								onInteractionLockChange={handleBlockInteractionLock}
								onClear={() => setHoveredBlock(null)}
							/>
						) : null}
						{editor ? (
							<EditorBubbleMenu
								editor={editor}
								scrollTarget={
									(autoGrow ? scrollTarget : scrollContainer) ?? undefined
								}
								onInsertLink={openLinkDialog}
							/>
						) : null}
						<EditorContent editor={editor} />
					</div>
				)}
				{!isCanvas ? (
					<div className="flex items-center justify-between gap-2 border-t border-edge-hairline bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground">
						<span>{wordCount} 字</span>
						<div className="flex items-center gap-1">
							<Button
								type="button"
								variant={sourceMode ? "secondary" : "ghost"}
								size="sm"
								title="切换 Markdown 源码 / 富文本"
								onClick={toggleSourceMode}
							>
								<Code2 /> 源码
							</Button>
							{importControls}
							{features.exportFile ? (
								<Button
									type="button"
									variant="ghost"
									size="sm"
									title="导出为 .md"
									onClick={handleExport}
								>
									<Download /> 导出
								</Button>
							) : null}
						</div>
					</div>
				) : null}
				<EmbedInsertDialog
					definition={embedPick}
					onSubmit={(source) => {
						if (!editor || !embedPick) return;
						// 弹层还开着，不在这里抢焦点；关闭后 returnFocus 把焦点还给插入处
						editor
							.chain()
							.insertContent({
								type: "codeBlock",
								attrs: { language: embedPick.languages[0] },
								content: [{ type: "text", text: source }],
							})
							.run();
					}}
					onClose={() => setEmbedPick(null)}
					returnFocus={() => editor?.commands.focus()}
				/>
				{/* 链接输入弹窗 */}
				<PromptDialog
					open={linkDialogOpen}
					onOpenChange={setLinkDialogOpen}
					title={linkDefault ? "编辑链接" : "插入链接"}
					label="链接地址"
					defaultValue={linkDefault}
					confirmLabel={linkDefault ? "保存" : "插入"}
					placeholder="https://"
					onConfirm={handleLinkConfirm}
				/>
			</div>
		);
	},
);

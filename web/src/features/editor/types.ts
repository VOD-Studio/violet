import type { EditorFeature } from "./lib/features";

/** 编辑器正文中的标题项，供目录栏展示与定位。 */
export interface EditorHeading {
	id: string;
	level: 1 | 2 | 3 | 4;
	text: string;
	/** 富文本模式下为 ProseMirror 位置；源码模式下为 0 基行号。 */
	position: number;
}

/** 命令式取值始终包含当前源码模式下尚未退出的修改。 */
export interface RichTextEditorHandle {
	insertImages: (images: Array<{ src: string; alt?: string }>) => void;
	getHTML: () => string;
	/** 源码模式返回当前输入；富文本模式返回节点序列化结果。 */
	getMarkdown: () => string;
	/** 按目录索引平滑滚动并定位到对应标题。 */
	scrollToHeading: (index: number) => void;
	/** 切换富文本 / Markdown 源码模式。 */
	toggleSourceMode: () => void;
	/** 导出当前文档为 .md 文件。 */
	exportMarkdown: () => void;
}

export interface RichTextEditorProps {
	value: string;
	onChange: (content: string) => void;
	/** 默认 HTML；Markdown 场景同样通过 onChange 实时同步源码。 */
	contentType?: "html" | "markdown";
	/** 缺省全量启用；禁用项同时从工具栏和节点 schema 移除。 */
	disabledFeatures?: readonly EditorFeature[];
	placeholder?: string;
	/** 下载文件名，不含扩展名。 */
	exportName?: string;
	/** 不传时使用编辑器自带的本地图片上传。 */
	onPickImage?: () => void;
	/** 不传则隐藏入口；返回 null 表示取消或失败。 */
	onImportUrl?: (url: string, opts: ImportUrlOpts) => Promise<ImportUrlResult | null>;
	onImportUrlMeta?: (meta: ImportUrlMeta) => void;
	onImportUrlWarnings?: (warnings: string[]) => void;
	/** 标题列表变化时同步给外部目录面板。 */
	onHeadingsChange?: (headings: EditorHeading[]) => void;
	/** 正文字数变化时同步给外部元信息栏。 */
	onWordCountChange?: (count: number) => void;
	/** 源码模式切换时通知外部工具栏。 */
	onSourceModeChange?: (sourceMode: boolean) => void;
	/** boxed：带边框与常驻工具栏（默认）；canvas：无框纸面画布，工具栏按需展开。 */
	appearance?: "boxed" | "canvas";
	/** canvas 模式下控制顶部格式工具栏是否展开。 */
	toolbarVisible?: boolean;
	className?: string;
	/** 最小高度，单位 px，默认 420。 */
	minHeight?: number;
	/** 内容撑开高度，交由外层容器滚动。 */
	autoGrow?: boolean;
	/** autoGrow 模式下由外层传入真实滚动容器，使气泡工具栏随滚动精准跟随。 */
	scrollTarget?: HTMLElement | null;
}

export interface ImportUrlOpts {
	/** 通过站点配置的 LLM 还原无法直接提取源码的公式。 */
	aiRestoreFormula: boolean;
}

export interface ImportUrlResult {
	html: string;
	/** 供父级回填表单空字段。 */
	meta?: ImportUrlMeta;
	/** 非致命导入提示，不阻止内容回填。 */
	warnings?: string[];
}

export interface ImportUrlMeta {
	title?: string;
	excerpt?: string;
	seo_title?: string;
	seo_description?: string;
}

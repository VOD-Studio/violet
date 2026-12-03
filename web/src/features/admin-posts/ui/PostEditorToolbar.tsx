import { formatTime } from "@shared/lib/date";
import {
	Button,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	iconProps,
} from "@violet/ui";
import {
	Archive,
	BookOpen,
	CalendarClock,
	ChevronDown,
	ChevronLeft,
	Code2,
	Download,
	Ellipsis,
	Eye,
	FileEdit,
	Link2,
	Maximize2,
	Minimize2,
	PanelRight,
	RotateCcw,
	Send,
	SlidersHorizontal,
	Type,
} from "lucide-react";
import { PostMarkdownImport } from "./PostMarkdownImport";

export interface PostEditorToolbarProps {
	/** 编辑模式用于区分新建/编辑文案 */
	isEdit: boolean;
	/** 提交进行中，禁用写操作按钮 */
	saving: boolean;
	/** 额外禁用状态，如加载骨架屏时 */
	disabled?: boolean;
	/** 顶部面包屑展示的标题或系列章位 */
	breadcrumb?: string;
	/** 最近一次服务端保存成功的时间（RFC3339）；仅服务端成功写入后才有值 */
	lastSavedAt?: string | null;
	/** 表单是否存在尚未提交到服务端的修改 */
	isDirty?: boolean;
	/** 是否有本机 localStorage 草稿暂存（与服务端已保存明确区分） */
	hasLocalBackup?: boolean;
	status?: string;
	slug?: string;
	/** 画布模式下格式工具栏是否展开 */
	formatBarOpen?: boolean;
	onToggleFormatBar?: () => void;
	/** 当前是否处于 Markdown 源码模式 */
	sourceMode?: boolean;
	onToggleSourceMode?: () => void;
	onExportMarkdown?: () => void;
	onBack: () => void;
	onSave?: () => void;
	onSaveInPlace?: () => void;
	onPublish?: () => void;
	onOpenSchedule?: (opener: HTMLButtonElement | null) => void;
	onRevertDraft?: () => void;
	onArchive?: () => void;
	onCopyLink?: () => void;
	onPreview?: () => void;
	onOpenVersions?: () => void;
	/** 清空（新建模式）/ 重置（编辑模式）当前编辑内容 */
	onReset?: () => void;
	/** 切换 Zen 专注模式 */
	onToggleZen?: () => void;
	/** 当前是否在 Zen 专注模式 */
	zenMode?: boolean;
	/** 右侧面板是否收起 */
	sidebarCollapsed?: boolean;
	/** 切换右侧面板收起/展开 */
	onToggleSidebar?: () => void;
	/** 打开文章设置（移动端侧滑抽屉） */
	onOpenSettings?: () => void;
}

/** PostEditorToolbar - 写文章顶栏：返回、面包屑、真实服务端保存态、预览、面板开关与深色分裂发布按钮。 */
export function PostEditorToolbar({
	isEdit,
	saving,
	disabled = false,
	breadcrumb,
	lastSavedAt,
	isDirty = false,
	hasLocalBackup = false,
	status,
	slug,
	formatBarOpen = false,
	onToggleFormatBar,
	sourceMode = false,
	onToggleSourceMode,
	onExportMarkdown,
	onBack,
	onSave,
	onSaveInPlace,
	onPublish,
	onOpenSchedule,
	onRevertDraft,
	onArchive,
	onCopyLink,
	onPreview,
	onOpenVersions,
	onReset,
	onToggleZen,
	zenMode = false,
	sidebarCollapsed = false,
	onToggleSidebar,
	onOpenSettings,
}: PostEditorToolbarProps) {
	const isDisabled = saving || disabled;
	const canSchedule =
		!!onOpenSchedule && (!isEdit || status === "draft" || status === "scheduled");

	const saveStatus = (() => {
		if (saving) return { dot: "bg-primary animate-pulse", text: "正在保存…" };
		if (isDirty) {
			return {
				dot: "bg-amber-500",
				text: hasLocalBackup ? "未保存（本机已暂存）" : "未保存",
			};
		}
		if (lastSavedAt) {
			return {
				dot: "bg-emerald-500",
				text: `已保存 ${formatTime(lastSavedAt)}`,
			};
		}
		return { dot: "bg-muted-foreground/40", text: "尚未保存到服务端" };
	})();

	const publishLabel =
		status === "scheduled" ? "立即发布" : status === "published" ? "更新发布" : "发布";

	const moreMenuItems = (includeMobileSettings: boolean) => (
		<>
			{includeMobileSettings && onOpenSettings && (
				<>
					<DropdownMenuItem onClick={onOpenSettings} disabled={isDisabled}>
						<SlidersHorizontal /> 文章设置
					</DropdownMenuItem>
					{onPreview ? (
						<DropdownMenuItem onClick={onPreview} disabled={disabled}>
							<Eye /> 实时预览
						</DropdownMenuItem>
					) : null}
					<DropdownMenuSeparator />
				</>
			)}
			{onToggleFormatBar && (
				<DropdownMenuItem onClick={onToggleFormatBar} disabled={disabled}>
					<Type />
					{formatBarOpen ? "收起格式工具栏" : "展开格式工具栏"}
				</DropdownMenuItem>
			)}
			{onToggleSourceMode && (
				<DropdownMenuItem onClick={onToggleSourceMode} disabled={disabled}>
					<Code2 />
					{sourceMode ? "切回富文本模式" : "切换 Markdown 源码"}
				</DropdownMenuItem>
			)}
			{onExportMarkdown && (
				<DropdownMenuItem onClick={onExportMarkdown} disabled={disabled}>
					<Download />
					导出 Markdown
				</DropdownMenuItem>
			)}
			{(onToggleFormatBar || onToggleSourceMode || onExportMarkdown) && (
				<DropdownMenuSeparator />
			)}
			{onToggleZen && !zenMode && (
				<DropdownMenuItem onClick={onToggleZen} disabled={isDisabled}>
					<Maximize2 /> 进入专注
				</DropdownMenuItem>
			)}
			{onReset && (
				<DropdownMenuItem onClick={onReset} disabled={isDisabled}>
					<RotateCcw />
					{isEdit ? "重置改动" : "清空内容"}
				</DropdownMenuItem>
			)}
			{isEdit && onOpenVersions && (
				<DropdownMenuItem onClick={onOpenVersions} disabled={isDisabled}>
					历史版本
				</DropdownMenuItem>
			)}
			<DropdownMenuItem
				onClick={() => window.open("/projects/violet/docs/editor", "_blank", "noopener")}
			>
				<BookOpen /> 语法手册
			</DropdownMenuItem>
		</>
	);

	return (
		<header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-2 border-b border-edge-hairline bg-card px-3 py-2 md:h-14 md:flex-nowrap md:gap-3 md:px-4 md:py-0">
			<div className="flex min-w-0 items-center gap-1.5 md:gap-2">
				{zenMode ? (
					onToggleZen && (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							onClick={onToggleZen}
							aria-label="退出专注"
							title="退出专注（Esc）"
						>
							<Minimize2 {...iconProps(16)} />
						</Button>
					)
				) : (
					<Button
						variant="ghost"
						size="sm"
						onClick={onBack}
						className="shrink-0 gap-1 px-2 text-foreground"
					>
						<ChevronLeft {...iconProps(16)} />
						文章
					</Button>
				)}
				<span className="hidden truncate text-sm text-muted-foreground sm:inline">
					{zenMode ? "专注写作" : breadcrumb || (isEdit ? "编辑文章" : "新建文章")}
				</span>
				<span
					aria-live="polite"
					className="hidden shrink-0 items-center gap-1.5 pl-1 text-xs text-muted-foreground sm:inline-flex"
				>
					<span
						aria-hidden="true"
						className={`size-1.5 rounded-full ${saveStatus.dot}`}
					/>
					<span className="tabular-nums">{saveStatus.text}</span>
				</span>
			</div>

			<div className="flex shrink-0 items-center gap-1 md:gap-1.5">
				{!isEdit && !zenMode && onSave && (
					<div className="hidden sm:block">
						<PostMarkdownImport />
					</div>
				)}
				{onPreview ? (
					<Button
						variant="ghost"
						size="sm"
						className="hidden sm:inline-flex"
						onClick={onPreview}
						disabled={disabled}
						title="预览当前编辑内容"
					>
						<Eye {...iconProps(14)} />
						预览
					</Button>
				) : null}

				{/* 桌面端收进更多图标菜单，保持顶栏清爽贴合画板；移动端保留「更多」文字按钮 */}
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							className="hidden lg:inline-flex"
							aria-label="更多写作工具"
							title="格式工具栏 / 源码 / 专注 / 手册"
						>
							<Ellipsis {...iconProps(16)} />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">{moreMenuItems(false)}</DropdownMenuContent>
				</DropdownMenu>

				{onToggleSidebar && (
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						className={`hidden lg:inline-flex ${sidebarCollapsed ? "text-muted-foreground" : "text-foreground"}`}
						onClick={onToggleSidebar}
						aria-label={sidebarCollapsed ? "展开文章设置面板" : "收起文章设置面板"}
						aria-pressed={!sidebarCollapsed}
						title={sidebarCollapsed ? "展开右侧面板" : "收起右侧面板"}
					>
						<PanelRight {...iconProps(16)} />
					</Button>
				)}

				{onOpenSettings && (
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						className="lg:hidden"
						onClick={onOpenSettings}
						aria-label="打开文章设置"
						title="设置 / 目录 / 版本"
					>
						<SlidersHorizontal {...iconProps(16)} />
					</Button>
				)}

				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button variant="outline" size="sm" className="lg:hidden" title="更多操作">
							更多
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">{moreMenuItems(true)}</DropdownMenuContent>
				</DropdownMenu>

				{onSave && (
					<Button variant="ghost" size="sm" onClick={onSave} disabled={isDisabled}>
						{isEdit && status !== "draft" ? "保存修改" : "保存草稿"}
					</Button>
				)}

				{onPublish && (
					<div className="inline-flex items-center gap-px">
						<Button
							variant="primary"
							size="sm"
							onClick={onPublish}
							disabled={isDisabled}
							className="rounded-l-full rounded-r-sm pr-3 pl-3.5"
						>
							{publishLabel}
						</Button>
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button
									variant="primary"
									size="sm"
									iconOnly
									disabled={isDisabled}
									aria-label="更多发布选项"
									className="w-7.5 rounded-l-sm rounded-r-full px-0"
								>
									<ChevronDown {...iconProps(14)} />
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end">
								{status !== "published" && (
									<DropdownMenuItem onClick={onPublish}>
										<Send />
										立即发布
									</DropdownMenuItem>
								)}
								{canSchedule && (
									<DropdownMenuItem
										onSelect={(e) => {
											onOpenSchedule(
												e.currentTarget instanceof HTMLButtonElement
													? e.currentTarget
													: null,
											);
										}}
									>
										<CalendarClock />
										{status === "scheduled" ? "修改定时时间" : "定时发布…"}
									</DropdownMenuItem>
								)}
								{onSaveInPlace && (
									<DropdownMenuItem onClick={onSaveInPlace}>
										<FileEdit />
										保存并继续编辑（⌘S）
									</DropdownMenuItem>
								)}
								{isEdit && status === "scheduled" && onRevertDraft && (
									<DropdownMenuItem onClick={onRevertDraft}>
										<FileEdit />
										取消定时（回到草稿）
									</DropdownMenuItem>
								)}
								{isEdit && status !== "archived" && onArchive && (
									<DropdownMenuItem onClick={onArchive}>
										<Archive />
										归档文章
									</DropdownMenuItem>
								)}
								{slug?.trim() && onCopyLink && (
									<>
										<DropdownMenuSeparator />
										<DropdownMenuItem onClick={onCopyLink}>
											<Link2 />
											复制文章链接
										</DropdownMenuItem>
									</>
								)}
							</DropdownMenuContent>
						</DropdownMenu>
					</div>
				)}
			</div>
		</header>
	);
}

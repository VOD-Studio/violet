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
	Eye,
	FileEdit,
	Link2,
	Maximize2,
	Minimize2,
	PanelRight,
	RotateCcw,
	Send,
	SlidersHorizontal,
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

/** PostEditorToolbar - 写文章顶栏：返回、当前标题、真实服务端保存状态、预览与发布动作。 */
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

	return (
		<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-edge-hairline pb-3">
			<div className="flex min-w-0 items-center gap-2">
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
						className="shrink-0 gap-1 px-2"
					>
						<ChevronLeft {...iconProps(16)} />
						文章
					</Button>
				)}
				<span className="truncate text-sm font-medium text-foreground">
					{zenMode ? "专注写作" : breadcrumb || (isEdit ? "编辑文章" : "新建文章")}
				</span>
				<span
					aria-live="polite"
					className="hidden shrink-0 items-center gap-1.5 text-xs text-muted-foreground sm:inline-flex"
				>
					<span
						aria-hidden="true"
						className={`size-1.5 rounded-full ${saveStatus.dot}`}
					/>
					<span className="tabular-nums">{saveStatus.text}</span>
				</span>
			</div>

			<div className="flex flex-wrap items-center justify-end gap-1.5">
				{!isEdit && !zenMode && onSave && <PostMarkdownImport />}
				{onPreview ? (
					<Button
						variant="ghost"
						size="sm"
						onClick={onPreview}
						disabled={disabled}
						title="预览当前编辑内容"
					>
						<Eye {...iconProps(14)} />
						预览
					</Button>
				) : null}
				{onToggleZen && !zenMode && (
					<Button
						variant="ghost"
						size="sm"
						className="hidden lg:inline-flex"
						onClick={onToggleZen}
						disabled={isDisabled}
						title="进入专注模式"
					>
						<Maximize2 {...iconProps(14)} />
						专注
					</Button>
				)}
				{onReset && (
					<Button
						variant="ghost"
						size="sm"
						className="hidden lg:inline-flex"
						onClick={onReset}
						disabled={isDisabled}
						title={isEdit ? "放弃改动，恢复到原始数据" : "清空所有内容并删除本地草稿"}
					>
						<RotateCcw {...iconProps(14)} />
						{isEdit ? "重置" : "清空"}
					</Button>
				)}
				<Button
					iconOnly
					asChild
					variant="ghost"
					size="sm"
					className="hidden lg:inline-flex"
				>
					<a
						href="/projects/violet/docs/editor"
						target="_blank"
						rel="noreferrer"
						aria-label="语法与功能手册（新标签页）"
						title="语法与功能手册（新标签页）"
					>
						<BookOpen {...iconProps(16)} />
					</a>
				</Button>
				{onToggleSidebar && (
					<Button
						iconOnly
						variant={sidebarCollapsed ? "ghost" : "secondary"}
						size="sm"
						className="hidden lg:inline-flex"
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
					<DropdownMenuContent align="end">
						{onOpenSettings && (
							<>
								<DropdownMenuItem onClick={onOpenSettings} disabled={isDisabled}>
									<SlidersHorizontal /> 文章设置
								</DropdownMenuItem>
								<DropdownMenuSeparator />
							</>
						)}
						{onToggleZen && !zenMode && (
							<DropdownMenuItem onClick={onToggleZen} disabled={isDisabled}>
								<Maximize2 /> 进入专注
							</DropdownMenuItem>
						)}
						{onReset && (
							<DropdownMenuItem onClick={onReset} disabled={isDisabled}>
								<RotateCcw />
								{isEdit ? "重置" : "清空"}
							</DropdownMenuItem>
						)}
						{isEdit && onOpenVersions && (
							<DropdownMenuItem onClick={onOpenVersions} disabled={isDisabled}>
								历史版本
							</DropdownMenuItem>
						)}
						<DropdownMenuItem
							onClick={() =>
								window.open("/projects/violet/docs/editor", "_blank", "noopener")
							}
						>
							<BookOpen /> 语法手册
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>

				{onSave && (
					<Button variant="outline" size="sm" onClick={onSave} disabled={isDisabled}>
						{isEdit && status !== "draft" ? "保存修改" : "保存草稿"}
					</Button>
				)}

				{onPublish && (
					<div className="inline-flex items-center">
						<Button
							size="sm"
							onClick={onPublish}
							disabled={isDisabled}
							className="rounded-r-none"
						>
							{publishLabel}
						</Button>
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button
									size="sm"
									iconOnly
									disabled={isDisabled}
									aria-label="更多发布选项"
									className="w-7 rounded-l-none border-l border-primary-foreground/20 px-0"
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
		</div>
	);
}

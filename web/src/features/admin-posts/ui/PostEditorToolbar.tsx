import {
	Button,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@violet/ui";

import {
	BookOpen,
	History,
	Maximize2,
	Minimize2,
	PanelRight,
	RotateCcw,
	SlidersHorizontal,
	X,
} from "lucide-react";
import { PostMarkdownImport } from "./PostMarkdownImport";

interface PostEditorToolbarProps {
	/** 编辑模式用于显示标题 */
	isEdit: boolean;
	/** 提交进行中，禁用按钮 */
	saving: boolean;
	/** 额外禁用状态，如加载骨架屏时 */
	disabled?: boolean;
	onBack: () => void;
	onSave?: () => void;
	onPublish?: () => void;
	status?: string;
	onOpenVersions?: () => void;
	/** 清空（新建模式）/ 重置（编辑模式）当前编辑内容 */
	onReset?: () => void;
	/** 切换 Zen 专注模式 */
	onToggleZen?: () => void;
	/** 当前是否在 Zen 专注模式 */
	zenMode?: boolean;
	/** 右侧栏是否收起 */
	sidebarCollapsed?: boolean;
	/** 切换右侧栏收起/展开 */
	onToggleSidebar?: () => void;
	/** 打开文章设置（移动端侧滑抽屉） */
	onOpenSettings?: () => void;
}

/** PostEditorToolbar - 编辑器顶栏，返回按钮 + 标题 + 重置/保存/发布/专注 */
export function PostEditorToolbar({
	isEdit,
	saving,
	disabled = false,
	onBack,
	onSave,
	status,
	onPublish,
	onOpenVersions,
	onReset,
	onToggleZen,
	zenMode = false,
	sidebarCollapsed = false,
	onToggleSidebar,
	onOpenSettings,
}: PostEditorToolbarProps) {
	const isDisabled = saving || disabled;

	return (
		<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
			<div className="flex shrink-0 items-center gap-3 whitespace-nowrap">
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
							<Minimize2 />
						</Button>
					)
				) : (
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						onClick={onBack}
						aria-label="返回列表"
						title="返回列表"
					>
						<X />
					</Button>
				)}
				<h1 className="text-lg font-semibold">
					{zenMode ? "专注写作" : isEdit ? "编辑文章" : "新建文章"}
				</h1>
			</div>
			<div className="flex flex-wrap items-center justify-end gap-2">
				{!isEdit && !zenMode && onSave && <PostMarkdownImport />}
				{/* 专注/重置/历史版本：桌面展开，移动端收进「更多」菜单；
				    文章设置仅移动端经「更多」打开侧滑抽屉（桌面右侧栏并排常显，无需入口） */}
				{onToggleSidebar && zenMode && (
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						className="hidden lg:flex"
						onClick={onToggleSidebar}
						aria-label={sidebarCollapsed ? "展开侧边栏" : "收起侧边栏"}
						title={sidebarCollapsed ? "展开侧边栏" : "收起侧边栏"}
					>
						<PanelRight className={sidebarCollapsed ? "size-4 opacity-50" : "size-4"} />
					</Button>
				)}
				{/* 专注/重置/历史版本：桌面展开，移动端收进「更多」菜单 */}
				{onToggleZen && !zenMode && (
					<Button
						variant="ghost"
						className="hidden lg:flex"
						onClick={onToggleZen}
						disabled={isDisabled}
						title="进入专注模式"
					>
						<Maximize2 className="size-4" />
						专注
					</Button>
				)}
				{onReset && (
					<Button
						variant="ghost"
						className="hidden lg:flex"
						onClick={onReset}
						disabled={isDisabled}
						title={isEdit ? "放弃改动，恢复到原始数据" : "清空所有内容并删除草稿"}
					>
						<RotateCcw className="size-4" />
						{isEdit ? "重置" : "清空"}
					</Button>
				)}
				{isEdit && (
					<Button
						variant="outline"
						className="hidden lg:flex"
						onClick={onOpenVersions}
						disabled={isDisabled}
					>
						<History className="size-4" /> 历史版本
					</Button>
				)}
				<Button iconOnly asChild variant="ghost" size="sm" className="hidden lg:flex">
					<a
						href="/projects/violet/docs/editor"
						target="_blank"
						rel="noreferrer"
						aria-label="语法与功能手册（新标签页）"
						title="语法与功能手册（新标签页）"
					>
						<BookOpen className="size-4" />
					</a>
				</Button>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button variant="outline" className="lg:hidden" title="更多操作">
							更多
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						{onOpenSettings && (
							<>
								<DropdownMenuItem onClick={onOpenSettings} disabled={isDisabled}>
									<SlidersHorizontal className="size-4" /> 文章设置
								</DropdownMenuItem>
								<DropdownMenuSeparator />
							</>
						)}
						{onToggleZen && !zenMode && (
							<DropdownMenuItem onClick={onToggleZen} disabled={isDisabled}>
								<Maximize2 className="size-4" /> 进入专注
							</DropdownMenuItem>
						)}
						{onReset && (
							<DropdownMenuItem onClick={onReset} disabled={isDisabled}>
								<RotateCcw className="size-4" />
								{isEdit ? "重置" : "清空"}
							</DropdownMenuItem>
						)}
						{isEdit && (
							<DropdownMenuItem onClick={onOpenVersions} disabled={isDisabled}>
								<History className="size-4" /> 历史版本
							</DropdownMenuItem>
						)}
						<DropdownMenuItem
							onClick={() =>
								window.open("/projects/violet/docs/editor", "_blank", "noopener")
							}
						>
							<BookOpen className="size-4" /> 语法手册
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
				{onSave && (
					<Button variant="outline" onClick={onSave} disabled={isDisabled}>
						{isEdit && status !== "draft" ? "保存修改" : "保存草稿"}
					</Button>
				)}
				{onPublish && (
					<Button onClick={onPublish} disabled={isDisabled}>
						{status === "scheduled" ? "立即发布" : "发布"}
					</Button>
				)}
			</div>
		</div>
	);
}

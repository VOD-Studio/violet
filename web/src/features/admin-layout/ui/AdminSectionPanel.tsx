import type { AdminNavigationSummary } from "@entities/admin-stats/model/navigation";
import { formatDate } from "@shared/lib/date";
import { Button, iconProps, ScrollArea } from "@violet/ui";
import { ChevronsLeft } from "lucide-react";
import type { MouseEventHandler } from "react";
import { sectionAction } from "../lib/section-action";
import type { AdminNavSection } from "../model/navigation";
import { AdminPanelAction } from "./AdminPanelAction";
import { AdminPanelLinks } from "./AdminPanelLinks";
import { AdminTodayPanel } from "./AdminTodayPanel";

/** 面板只接收当前用户有权预览的分区；传入 `onCollapse` 才展示桌面收起按钮。 */
export interface AdminSectionPanelProps {
	section: AdminNavSection;
	pathname: string;
	permissions: readonly string[];
	summary?: AdminNavigationSummary;
	onNavigate?: () => void;
	/** 保留原始点击事件，让轨道区分鼠标点击和键盘激活后需要的回焦。 */
	onCollapse?: MouseEventHandler<HTMLButtonElement>;
}

/** 目录、读数和动作都属于当前分区；路由不随预览切换。 */
export function AdminSectionPanel({
	section,
	pathname,
	permissions,
	summary,
	onNavigate,
	onCollapse,
}: AdminSectionPanelProps) {
	const overview = section.id === "overview";
	const pending = summary?.pending[section.id];
	const action = overview ? undefined : sectionAction(section, permissions, summary);
	return (
		<div className="flex h-full min-h-0 flex-col">
			<div className="flex shrink-0 items-start justify-between gap-2 px-4 pt-4 pb-3">
				<div>
					<h2 className="text-lg font-semibold">{overview ? "今天" : section.label}</h2>
					<p className="mt-0.5 text-xs text-muted-foreground">
						{overview
							? formatDate(Date.now(), "weekday-date")
							: `${section.entries.length} 个栏目${pending === undefined ? "" : ` · ${pending} 项待处理`}`}
					</p>
				</div>
				{onCollapse && (
					<Button
						iconOnly
						size="sm"
						variant="ghost"
						className="admin-sidebar__collapse"
						aria-label="收起侧边栏"
						aria-expanded
						onClick={onCollapse}
					>
						<ChevronsLeft {...iconProps(16)} />
					</Button>
				)}
			</div>
			{overview ? (
				<AdminTodayPanel
					permissions={permissions}
					summary={summary}
					onNavigate={onNavigate}
				/>
			) : (
				<>
					<ScrollArea
						aria-label={`${section.label}栏目`}
						className={
							onCollapse
								? "min-h-0 flex-1 px-1.5 [--v-scroll-area-surface:var(--card)]"
								: "min-h-0 shrink px-1.5 [--v-scroll-area-surface:var(--popover)]"
						}
						tabIndex={-1}
					>
						<AdminPanelLinks
							entries={section.entries}
							pathname={pathname}
							counts={summary?.counts}
							onNavigate={onNavigate}
						/>
					</ScrollArea>
					{action && <AdminPanelAction {...action} onNavigate={onNavigate} />}
				</>
			)}
		</div>
	);
}

import type { NavigationMetrics } from "@entities/admin-stats/model/navigation";
import { Link } from "@tanstack/react-router";
import { iconProps, ListHighlight, ListHighlightItem } from "@violet/ui";
import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { type ReactElement, type ReactNode, useLayoutEffect, useState } from "react";
import type { AdminNavEntry } from "../model/navigation";
import "./admin-panel-links.css";

const row =
	"admin-panel-links__row flex min-h-10 w-full items-center rounded-lg px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-ring";
const rowContent = "flex min-w-0 flex-1 items-center gap-2.5";
const suffixes: Record<string, string> = {
	"/admin/comments": " 待审",
	"/admin/friend-links": " 申请",
	"/admin/subscriptions": " 失败",
	"/admin/announcements": " 生效",
};
const number = new Intl.NumberFormat("zh-CN");

function countText(to: string | undefined, counts: NavigationMetrics["counts"] | undefined) {
	if (
		!to ||
		to === "/admin/posts/new" ||
		to.startsWith("/admin/settings") ||
		to === "/admin/system"
	)
		return;
	const value = counts?.[to];
	return value === undefined ? "—" : `${number.format(value)}${suffixes[to] ?? ""}`;
}

/** 当前地址落在哪个栏目，返回该栏目的目的地址；侧栏据此高亮。 */
export function matchEntry(
	entries: readonly AdminNavEntry[],
	pathname: string,
): string | undefined {
	let best: { to: string; length: number } | undefined;
	for (const entry of entries) {
		if (entry.children) {
			const to = matchEntry(entry.children, pathname);
			if (to && (!best || to.length > best.length)) best = { to, length: to.length };
			continue;
		}
		if (!entry.to) continue;
		// 栏目下任一页面命中都算当前栏目，取最长的那条，避免短前缀抢走更具体的栏目。
		for (const path of [entry.to, ...(entry.paths ?? [])]) {
			const hit = pathname === path || pathname.startsWith(`${path}/`);
			if (hit && (!best || path.length > best.length))
				best = { to: entry.to, length: path.length };
		}
	}
	return best?.to;
}

interface PanelEntryProps {
	entry: AdminNavEntry;
	index: number;
	active?: string;
	counts?: NavigationMetrics["counts"];
	onNavigate?: () => void;
}

interface PanelBranchProps {
	/** 当前页面属于此目录；目录收起时由标题接替子项的高亮。 */
	current: boolean;
	summary: ReactElement;
	children: ReactNode;
}

/** 子链接常驻，由原生 details 即时控制 Tab 顺序；收起时标题先于隐藏叶项接管高亮。 */
function PanelBranch({ current, summary, children }: PanelBranchProps) {
	const [open, setOpen] = useState(current);
	// 进入另一目录时揭示当前项；离开时不收起用户已打开的目录。
	useLayoutEffect(() => {
		if (current) setOpen(true);
	}, [current]);
	return (
		<details
			open={open}
			onToggle={(event) => setOpen(event.currentTarget.open)}
			className="group/branch"
		>
			<ListHighlightItem
				selected={current && !open}
				aria-current={current && !open ? "location" : undefined}
			>
				{summary}
			</ListHighlightItem>
			{children}
		</details>
	);
}

function PanelEntry({ entry, index, active, counts, onNavigate }: PanelEntryProps) {
	const style = { animationDelay: `${index * 30}ms` };
	const Icon = entry.icon;
	const { children, to } = entry;
	if (children?.length) {
		const current = active && matchEntry(children, active);
		const meta = countText(children[0]?.to, counts);
		return (
			<PanelBranch
				current={!!current}
				summary={
					<summary
						className={cn(
							row,
							"cursor-pointer list-none [&::-webkit-details-marker]:hidden",
						)}
						style={style}
					>
						<span className={rowContent}>
							<Icon {...iconProps(16)} />
							<span className="flex-1">{entry.label}</span>
							{meta && (
								<span className="text-xs tabular-nums text-muted-foreground">
									{meta}
								</span>
							)}
							<ChevronDown
								{...iconProps(14)}
								className="admin-panel-links__chevron transition-transform group-open/branch:rotate-180 motion-reduce:transition-none"
							/>
						</span>
					</summary>
				}
			>
				<div className="grid gap-1 pt-1 pl-3">
					{children.map((child, index) => (
						<PanelEntry
							key={child.label}
							entry={child}
							index={index}
							active={active}
							counts={counts}
							onNavigate={onNavigate}
						/>
					))}
				</div>
			</PanelBranch>
		);
	}
	if (!to) return null;
	const meta = countText(to, counts);
	return (
		<ListHighlightItem selected={active === to}>
			<Link
				to={to}
				activeOptions={{ exact: true }}
				aria-current={active === to ? "page" : undefined}
				onClick={onNavigate}
				className={row}
				style={style}
			>
				<span className={rowContent}>
					<Icon {...iconProps(16)} />
					<span className="flex-1">{entry.label}</span>
					{meta && (
						<span className="text-xs tabular-nums text-muted-foreground">{meta}</span>
					)}
				</span>
			</Link>
		</ListHighlightItem>
	);
}

/** 同一份授权目录用于展开面板和悬停浮卡；`counts` 未到时显示占位，不编造零值。 */
export interface AdminPanelLinksProps {
	entries: readonly AdminNavEntry[];
	/** 按书签路径匹配实际页面，不随分区预览改变。 */
	pathname: string;
	counts?: NavigationMetrics["counts"];
	/** 仅在激活链接时通知宿主；浏览和展开子栏目不关闭浮卡。 */
	onNavigate?: () => void;
}

/** 按最长匹配路径标记当前页；临时悬停与键盘焦点不改变该选择。 */
export function AdminPanelLinks({ entries, pathname, counts, onNavigate }: AdminPanelLinksProps) {
	const active = matchEntry(entries, pathname.replace(/\/$/, ""));
	const links = entries.map((entry, index) => (
		<PanelEntry
			key={entry.label}
			entry={entry}
			index={index}
			active={active}
			counts={counts}
			onNavigate={onNavigate}
		/>
	));
	return (
		<ListHighlight>
			<div className="admin-panel-links grid gap-1">{links}</div>
		</ListHighlight>
	);
}

import type { NavigationMetrics } from "@entities/admin-stats/model/navigation";
import { Link } from "@tanstack/react-router";
import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import type { AdminNavEntry } from "../model/navigation";

const row =
	"flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring";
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

function matchEntry(entries: readonly AdminNavEntry[], pathname: string): string | undefined {
	let best: string | undefined;
	for (const { to, children } of entries) {
		const match = children ? matchEntry(children, pathname) : to;
		if (
			match &&
			(pathname === match || pathname.startsWith(`${match}/`)) &&
			(!best || match.length > best.length)
		)
			best = match;
	}
	return best;
}

interface PanelEntryProps {
	entry: AdminNavEntry;
	active?: string;
	counts?: NavigationMetrics["counts"];
	onNavigate?: () => void;
}

function PanelEntry({ entry, active, counts, onNavigate }: PanelEntryProps) {
	const Icon = entry.icon;
	const { children, to } = entry;
	if (children?.length) {
		const current = children.some((item) => item.to === active && active !== undefined);
		const meta = countText(children[0]?.to, counts);
		return (
			<details open={current || undefined} className="group/branch">
				<summary
					className={cn(
						row,
						"cursor-pointer list-none [&::-webkit-details-marker]:hidden",
					)}
				>
					<Icon {...iconProps(16)} />
					<span className="flex-1">{entry.label}</span>
					{meta && (
						<span className="text-xs tabular-nums text-muted-foreground">{meta}</span>
					)}
					<ChevronDown
						{...iconProps(14)}
						className="transition-transform group-open/branch:rotate-180 motion-reduce:transition-none"
					/>
				</summary>
				<div className="grid gap-0.5 py-1 pl-3">
					{children.map((child) => (
						<PanelEntry
							key={child.label}
							entry={child}
							active={active}
							counts={counts}
							onNavigate={onNavigate}
						/>
					))}
				</div>
			</details>
		);
	}
	if (!to) return null;
	const meta = countText(to, counts);
	return (
		<Link
			to={to}
			activeOptions={{ exact: true }}
			aria-current={active === to ? "page" : undefined}
			onClick={onNavigate}
			className={cn(row, active === to && "bg-selected font-medium text-selected-foreground")}
		>
			<Icon {...iconProps(16)} />
			<span className="flex-1">{entry.label}</span>
			{meta && <span className="text-xs tabular-nums text-muted-foreground">{meta}</span>}
		</Link>
	);
}

/** 用最长的真实目的地匹配书签，文章列表不会盖过新建文章。 */
export function AdminPanelLinks({
	entries,
	pathname,
	counts,
	onNavigate,
}: {
	entries: readonly AdminNavEntry[];
	pathname: string;
	counts?: NavigationMetrics["counts"];
	onNavigate?: () => void;
}) {
	const active = matchEntry(entries, pathname.replace(/\/$/, ""));
	return entries.map((entry) => (
		<PanelEntry
			key={entry.label}
			entry={entry}
			active={active}
			counts={counts}
			onNavigate={onNavigate}
		/>
	));
}

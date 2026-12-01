import { Link } from "@tanstack/react-router";
import { iconProps } from "@violet/ui";
import { ArrowRight, Inbox, Link2, MessageSquare, Rss } from "lucide-react";
import "./overview-operations.css";

const queues = [
	{ permission: "comments", path: "/admin/comments", title: "评论待审", icon: MessageSquare },
	{ permission: "friends", path: "/admin/friend-links", title: "友链申请", icon: Link2 },
	{ permission: "feeds", path: "/admin/subscriptions", title: "订阅连续失败", icon: Rss },
] as const;

interface OverviewQueuesProps {
	counts?: Partial<Record<string, number>>;
	canSee: Record<(typeof queues)[number]["permission"], boolean>;
	failed: boolean;
}

/** 汇总有权处理的队列；计数未知时仍保留对应筛选入口，但不展示推算的总数或占比。 */
export function OverviewQueues({ counts, canSee, failed }: OverviewQueuesProps) {
	const rows = queues.filter(({ permission }) => canSee[permission]);
	if (!rows.length) return null;
	const complete = !failed && rows.every(({ path }) => counts?.[path] !== undefined);
	const total = complete
		? rows.reduce((sum, { path }) => sum + (counts?.[path] ?? 0), 0)
		: undefined;
	const next = rows.find(({ path }) => !failed && (counts?.[path] ?? 0) > 0) ?? rows[0];
	return (
		<article className="overview-card" aria-label="待处理">
			<header className="overview-card-heading">
				<Inbox {...iconProps(16)} />
				<h2>待处理</h2>
				<span className="overview-card-meta">
					{rows.length} 类 ·{" "}
					{total === undefined
						? counts || failed
							? "数量未知"
							: "读取中"
						: `${total} 项`}
				</span>
			</header>
			{rows.map(({ path, title, icon: Icon, permission }) => {
				const count = failed ? undefined : counts?.[path];
				return (
					<Link
						key={path}
						to={path}
						search={permission === "feeds" ? { filter: "failing" } : {}}
						className="overview-queue"
						data-kind={permission}
					>
						<span className="overview-queue-label">
							<span aria-hidden="true" className="overview-queue-icon">
								<Icon {...iconProps(16)} />
								<ArrowRight {...iconProps(16)} />
							</span>
							{title}
							<b>{count ?? "—"}</b>
						</span>
						<span aria-hidden="true" className="overview-queue-track">
							{total !== undefined && count !== undefined && (
								<i style={{ width: `${total ? (count * 100) / total : 0}%` }} />
							)}
						</span>
					</Link>
				);
			})}
			<div className="overview-ops-footer">
				<span>
					{total === 0
						? "暂无待处理事项"
						: total === undefined && (failed || counts)
							? "可进入列表查看"
							: null}
				</span>
				<Link
					to={next.path}
					search={next.permission === "feeds" ? { filter: "failing" } : {}}
				>
					去处理 <ArrowRight {...iconProps(14)} />
				</Link>
			</div>
		</article>
	);
}

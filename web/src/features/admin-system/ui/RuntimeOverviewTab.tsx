import { useOverviewHttpStatus } from "@features/admin-stats/api/queries";
import { formatDateTime } from "@shared/lib/date";
import { Button, Skeleton } from "@violet/ui";
import { Cpu, Database, HardDrive, Layers, MemoryStick, Timer, Wifi } from "lucide-react";
import type { ReactNode } from "react";
import { useSystemSnapshot } from "../api/queries";
import type { SystemDependencyCheckDTO, SystemSnapshotDTO } from "../model/types";
import { formatBytes, formatPercent, formatUptime } from "./format";
import { ServerStatusTab } from "./ServerStatusTab";

/** 运行状态页签：四张读数卡 + 依赖逐行状态，下方保留既有实时监控明细。 */
export function RuntimeOverviewTab({ userId }: { userId: string }) {
	// 轮询交给下方监控明细的开关控制；这里只读同一份快照缓存，避免暂停后仍被拉起轮询。
	const snapshotQ = useSystemSnapshot({ polling: false });
	const httpQ = useOverviewHttpStatus(userId);
	// 刷新失败时 TanStack Query 仍保留上一份 data；此时不把旧读数当作当前状态展示。
	const snapshot = snapshotQ.error ? undefined : snapshotQ.data;

	return (
		<div className="space-y-6 pt-5">
			{snapshotQ.isLoading ? (
				<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
					{["cpu", "memory", "disk", "uptime"].map((key) => (
						<Skeleton key={key} className="h-28 rounded-lg" />
					))}
				</div>
			) : snapshotQ.error || !snapshot ? (
				<div className="border-destructive/40 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 text-sm">
					<span className="text-destructive">服务器读数获取失败，下面的数值不可用。</span>
					<Button size="sm" variant="outline" onClick={() => void snapshotQ.refetch()}>
						重试
					</Button>
				</div>
			) : (
				<ReadingCards snapshot={snapshot} release={httpQ} />
			)}

			<section aria-labelledby="system-dependencies-heading">
				<h3 id="system-dependencies-heading" className="mb-1 font-semibold">
					依赖服务
				</h3>
				<p className="text-muted-foreground mb-3 text-xs">
					延迟为最近一次探活读数，不代表历史可用率。
				</p>
				<ul className="divide-border divide-y rounded-lg border">
					<DependencyRow
						name="PostgreSQL"
						icon={<Database className="size-4" />}
						dep={snapshot?.dependencies.postgres}
						unavailable={Boolean(snapshotQ.error)}
					/>
					<DependencyRow
						name="Redis"
						icon={<Wifi className="size-4" />}
						dep={snapshot?.dependencies.redis}
						unavailable={Boolean(snapshotQ.error)}
					/>
					<li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
						<span className="flex items-center gap-1.5 text-sm font-medium">
							<Layers className="size-4" />
							任务队列
						</span>
						<span className="flex flex-wrap items-center gap-2 text-xs">
							<span className="text-muted-foreground">队列积压与失败数暂未采集</span>
							<StateBadge state="uncollected" />
						</span>
					</li>
				</ul>
			</section>

			<section aria-labelledby="system-monitor-heading">
				<h3 id="system-monitor-heading" className="font-semibold">
					实时监控
				</h3>
				<ServerStatusTab />
			</section>
		</div>
	);
}

interface ReleaseQuery {
	data?: { version: string; deployedAt?: string };
	isLoading: boolean;
	error: unknown;
}

function ReadingCards({
	snapshot,
	release,
}: {
	snapshot: SystemSnapshotDTO;
	release: ReleaseQuery;
}) {
	const busiestDisk = snapshot.disk.reduce<SystemSnapshotDTO["disk"][number] | undefined>(
		(top, disk) => (!top || disk.usedPercent > top.usedPercent ? disk : top),
		undefined,
	);

	return (
		<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
			<ReadingCard
				icon={<Cpu className="size-4" />}
				label="CPU"
				value={formatPercent(snapshot.cpu.usagePercent)}
				detail={`${snapshot.cpu.cores} 核`}
			/>
			<ReadingCard
				icon={<MemoryStick className="size-4" />}
				label="内存"
				value={formatPercent(snapshot.memory.usedPercent)}
				detail={`${formatBytes(snapshot.memory.usedBytes)} / ${formatBytes(snapshot.memory.totalBytes)}`}
			/>
			<ReadingCard
				icon={<HardDrive className="size-4" />}
				label="磁盘"
				value={busiestDisk ? formatPercent(busiestDisk.usedPercent) : "未采集"}
				detail={
					busiestDisk
						? `${busiestDisk.path} · ${formatBytes(busiestDisk.usedBytes)} / ${formatBytes(busiestDisk.totalBytes)}`
						: "没有可读的挂载点"
				}
			/>
			<ReadingCard
				icon={<Timer className="size-4" />}
				label="运行时长"
				value={formatUptime(snapshot.runtime.uptimeSeconds)}
				detail={<ReleaseDetail release={release} />}
			/>
		</div>
	);
}

function ReleaseDetail({ release }: { release: ReleaseQuery }) {
	if (release.isLoading) return "正在读取版本…";
	if (release.error || !release.data) return "版本信息读取失败";
	const { version, deployedAt } = release.data;
	return (
		<>
			<span className="block">版本 {version || "未记录"}</span>
			<span className="block">
				{deployedAt ? `部署于 ${formatDateTime(deployedAt)}` : "部署时间未记录"}
			</span>
		</>
	);
}

function ReadingCard({
	icon,
	label,
	value,
	detail,
}: {
	icon: ReactNode;
	label: string;
	value: string;
	detail: ReactNode;
}) {
	return (
		<div className="bg-muted/50 rounded-lg p-4">
			<p className="text-muted-foreground flex items-center gap-1.5 text-xs">
				{icon}
				{label}
			</p>
			<p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
			<div className="text-muted-foreground mt-1 text-xs break-all">{detail}</div>
		</div>
	);
}

type DependencyState = "ok" | "unreachable" | "uncollected";

const STATE_TEXT: Record<DependencyState, string> = {
	ok: "正常",
	unreachable: "不可达",
	uncollected: "未采集",
};

const STATE_CLASS: Record<DependencyState, string> = {
	ok: "bg-chart-2/20 text-chart-2",
	unreachable: "bg-destructive/20 text-destructive",
	uncollected: "bg-muted text-muted-foreground",
};

function StateBadge({ state }: { state: DependencyState }) {
	return (
		<span className={`${STATE_CLASS[state]} rounded-full px-2 py-0.5 text-xs font-medium`}>
			{STATE_TEXT[state]}
		</span>
	);
}

/** 读数取不到时显示未采集，不把缺失当成不可达或 0。 */
function DependencyRow({
	name,
	icon,
	dep,
	unavailable,
}: {
	name: string;
	icon: ReactNode;
	dep?: SystemDependencyCheckDTO;
	unavailable: boolean;
}) {
	let state: DependencyState = "uncollected";
	let detail = unavailable ? "服务器读数获取失败" : "等待首次探活";
	if (dep) {
		if (dep.connected) {
			state = "ok";
			detail = `单次探活 ${dep.latencyMs}ms · 连接池 ${dep.pool.inUse} 使用 / ${dep.pool.idle} 空闲 / ${dep.pool.maxOpen} 上限`;
		} else {
			state = "unreachable";
			detail = dep.error || "探活失败";
		}
	}
	return (
		<li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
			<span className="flex items-center gap-1.5 text-sm font-medium">
				{icon}
				{name}
			</span>
			<span className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
				<span
					className={
						state === "unreachable"
							? "text-destructive break-all"
							: "text-muted-foreground break-all"
					}
				>
					{detail}
				</span>
				<StateBadge state={state} />
			</span>
		</li>
	);
}

import { formatDateTime } from "@shared/lib/date";
import { Link } from "@tanstack/react-router";
import { Button, iconProps } from "@violet/ui";
import { Server } from "lucide-react";
import { useOverviewHttpStatus } from "../api/queries";
import { formatOverviewNumber } from "../lib/metrics";
import type { OverviewHttpStatus } from "../model/overview";
import { OverviewNumber } from "./OverviewNumber";

const statusLabels = { ok: "运行正常", degraded: "运行异常", unknown: "状态未知" } as const;
const HOUR_MS = 3_600_000;

function LatencyChart({ hours, now }: { hours: OverviewHttpStatus["hourly"]; now: number }) {
	if (!hours.length) return <p className="overview-chart-empty">暂无小时采样</p>;
	const end = Math.floor(now / HOUR_MS);
	const peak = Math.max(1, ...hours.map((hour) => hour.p95Ms));
	const segments: string[] = [];
	const points: { x: number; y: number; at: string }[] = [];
	let previous: number | undefined;
	for (const hour of hours) {
		const bucket = Math.floor(Date.parse(hour.at) / HOUR_MS);
		const x = ((bucket - end + 24) / 24) * 224 + 3;
		const y = 70 - (hour.p95Ms / peak) * 58;
		if (x < 0 || x > 230) continue;
		// 无流量的小时不插值，断点不能画成持续有采样的曲线。
		segments.push(`${previous === bucket - 1 ? "L" : "M"}${x},${y}`);
		points.push({ x, y, at: hour.at });
		previous = bucket;
	}
	return (
		<svg
			className="overview-latency"
			viewBox="0 0 230 78"
			preserveAspectRatio="none"
			role="img"
			aria-label={`各小时 HTTP P95：${hours.map((h) => `${formatDateTime(h.at, "short-minute")} ${h.p95Ms} 毫秒`).join("；")}`}
		>
			<path
				d={segments.join(" ")}
				fill="none"
				stroke="currentColor"
				strokeWidth="2"
				vectorEffect="non-scaling-stroke"
			/>
			{points.map((p) => (
				<circle key={p.at} cx={p.x} cy={p.y} r="2.5" fill="currentColor" />
			))}
		</svg>
	);
}

/** 服务端 HTTP 观测独立于内容统计；数据库探活、服务启动时间不能替代接口延迟或部署时间。 */
export function OverviewSystem({ userId }: { userId: string }) {
	const query = useOverviewHttpStatus(userId);
	const data = query.data;
	return (
		<article className="overview-card overview-system">
			<h2 className="overview-card-heading">
				<Server {...iconProps(16)} />
				系统
				{data && (
					<span
						className="overview-badge overview-trailing"
						data-direction={
							data.status === "ok"
								? "up"
								: data.status === "degraded"
									? "down"
									: undefined
						}
					>
						{statusLabels[data.status]}
					</span>
				)}
			</h2>
			{data ? (
				<>
					<div className="overview-reading">
						<b>
							{data.lastMs === null ? (
								"—"
							) : (
								<>
									<OverviewNumber value={data.lastMs} decimals={3} />
									<small> ms</small>
								</>
							)}
						</b>
						<span className="overview-badge">
							{data.p95Ms === null
								? "暂无 P95"
								: `P95 ${formatOverviewNumber(data.p95Ms)} ms`}
						</span>
					</div>
					<p
						className="overview-card-caption"
						title="仅统计当前 API 实例已完成的常规 HTTP 请求，重启后重新采样；按小时估算 P95，无样本处留空。"
					>
						接口响应 · 近 24 小时 · {formatOverviewNumber(data.samples)} 次请求
					</p>
					<LatencyChart hours={data.hourly} now={query.dataUpdatedAt} />
				</>
			) : (
				<p role="status" className="overview-chart-empty">
					{query.isError ? "接口观测暂不可用" : "正在读取接口观测…"}
				</p>
			)}
			{query.isError && (
				<Button variant="ghost" size="sm" onClick={() => void query.refetch()}>
					重试系统观测
				</Button>
			)}
			<div className="overview-system-footer">
				<span>
					{data?.version || "版本未提供"} ·{" "}
					{data?.deployedAt ? (
						<time dateTime={data.deployedAt}>
							{formatDateTime(data.deployedAt, "short-minute")} 部署
						</time>
					) : (
						"部署时间未提供"
					)}
				</span>
				<Button asChild size="sm">
					<Link to="/admin/system">系统面板</Link>
				</Button>
			</div>
		</article>
	);
}

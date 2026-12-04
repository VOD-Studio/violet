import {
	useAdminResumeRendererHealth,
	useRestartAdminResumeRenderer,
} from "@entities/resume/api/queries";
import { resumeErrorMessage } from "@entities/resume/model/helpers";
import { Badge, Button, Card, ConfirmDialog, ProgressBar, Skeleton } from "@violet/ui";
import { Check, RefreshCw, RotateCcw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/** 渲染器容器预装字体清单（与 `api/Dockerfile.renderer` 一致） */
const PREINSTALLED_FONTS = [
	"Noto Sans CJK SC",
	"Noto Serif CJK SC",
	"Inter",
	"JetBrains Mono",
] as const;

/** 后台「渲染服务」标签页属性 */
export interface AdminRendererTabProps {
	/** 当前管理员是否具备 `resume:manage` 权限（控制平滑重启按钮可见性） */
	canManage: boolean;
}

/**
 * 后台简历治理「渲染服务」监控标签页（对齐 UED `AdminResumesRenderer`）。
 *
 * 实时展示独立内网 Go + Chromium 无头渲染服务（`resume-renderer`）的健康状态、
 * 并发/排队/PSS 物理内存/滚动重启进度、预装字体与限制、真实 PDF 磁盘缓存占用，
 * 并提供排空在途任务后平滑重启 Chromium 的治理操作。
 */
export function AdminRendererTab({ canManage }: AdminRendererTabProps) {
	const healthQuery = useAdminResumeRendererHealth(true);
	const restartMutation = useRestartAdminResumeRenderer();
	const [restartConfirmOpen, setRestartConfirmOpen] = useState(false);

	const handleConfirmRestart = async () => {
		try {
			await restartMutation.mutateAsync();
			toast.success("已发起平滑重启，渲染服务将在排空在途任务后拉起新 Chromium 实例");
			setRestartConfirmOpen(false);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "平滑重启渲染服务失败"));
		}
	};

	if (healthQuery.isLoading) {
		return (
			<div className="space-y-4">
				<Skeleton className="h-44 w-full rounded-2xl" />
				<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
					<Skeleton className="h-56 w-full rounded-2xl" />
					<Skeleton className="h-56 w-full rounded-2xl" />
				</div>
				<Skeleton className="h-36 w-full rounded-2xl" />
			</div>
		);
	}

	const h = healthQuery.data;
	const maxConcurrent = h?.max_concurrent || 4;
	const maxQueue = h?.max_queue || 16;
	const maxRssMB = h?.max_browser_rss_mb || 1024;
	const maxJobs = h?.max_jobs_per_browser || 200;
	const activeJobs = h?.active_jobs ?? 0;
	const queuedJobs = h?.queued_jobs ?? 0;
	const rssMB = h?.rss_mb ?? 0;
	const totalRendered = h?.total_rendered ?? 0;
	const jobsSinceRestart = maxJobs > 0 ? totalRendered % maxJobs : 0;

	const statusBadge = !h?.configured ? (
		<Badge tone="neutral">未配置</Badge>
	) : h.healthy ? (
		<Badge tone="ok">正常</Badge>
	) : (
		<Badge tone="danger">异常</Badge>
	);

	return (
		<div className="space-y-4">
			{/* 1. 顶部服务总览与核心指标 */}
			<Card className="gap-0 rounded-2xl p-6 shadow-xs">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div className="min-w-0 space-y-1">
						<div className="flex flex-wrap items-center gap-2.5">
							<h2 className="font-mono font-semibold text-base text-foreground">
								resume-renderer
							</h2>
							{statusBadge}
							{h?.configured && h.healthy && (
								<span className="text-xs text-muted-foreground">
									{h.browser_connected ? "常驻浏览器已就绪" : "按需冷启动待命"}
								</span>
							)}
						</div>
						<p className="text-xs leading-relaxed text-muted-foreground">
							渲染器 v{h?.renderer_version || "1.0"}
							{h?.chromium_version ? ` · ${h.chromium_version}` : " · Chromium"}{" "}
							常驻进程 · 部署在无外网出口的内网，只接收 API 的请求；头像由 API
							校验后内联，渲染器不发起任何网络请求。
						</p>
					</div>

					<div className="flex shrink-0 items-center gap-2">
						<Button
							size="sm"
							variant="secondary"
							disabled={healthQuery.isFetching}
							onClick={() => void healthQuery.refetch()}
						>
							<RefreshCw
								className={
									healthQuery.isFetching ? "size-3.5 animate-spin" : "size-3.5"
								}
							/>
							刷新状态
						</Button>
						{canManage && h?.configured && (
							<Button
								size="sm"
								variant="secondary"
								disabled={!h.healthy || restartMutation.isPending}
								onClick={() => setRestartConfirmOpen(true)}
							>
								<RotateCcw className="size-3.5" />
								平滑重启
							</Button>
						)}
					</div>
				</div>

				{h && !h.healthy && h.message && (
					<div className="mt-4 rounded-xl bg-muted/60 px-4 py-3 text-xs text-muted-foreground">
						{h.message}
					</div>
				)}

				<div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
					<MetricTile value={totalRendered.toLocaleString()} label="累计渲染（次）" />
					<MetricTile
						value={(h?.total_failed ?? 0).toLocaleString()}
						label="累计失败（次）"
					/>
					<MetricTile
						value={(h?.browser_restarts ?? 0).toLocaleString()}
						label="平滑重启（次）"
					/>
					<MetricTile value={`${rssMB} MB`} label="当前物理内存（PSS）" />
				</div>
			</Card>

			{/* 2. 中部双栏：实例容量进度 + 字体与安全限制 */}
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
				<Card className="gap-0 rounded-2xl p-6 shadow-xs">
					<h3 className="font-semibold text-base text-foreground">实例</h3>
					<p className="mt-1 text-xs text-muted-foreground">
						每次渲染使用独立的 BrowserContext，用完即销毁。
					</p>

					<div className="mt-5 space-y-4">
						<CapacityRow
							label="并发"
							valueText={`${activeJobs} / ${maxConcurrent}`}
							percent={(activeJobs / Math.max(1, maxConcurrent)) * 100}
						/>
						<CapacityRow
							label="排队"
							valueText={`${queuedJobs} / ${maxQueue}`}
							percent={(queuedJobs / Math.max(1, maxQueue)) * 100}
						/>
						<CapacityRow
							label="内存（PSS）"
							valueText={`${rssMB} MB / ${maxRssMB} MB`}
							percent={(rssMB / Math.max(1, maxRssMB)) * 100}
							status={rssMB > maxRssMB * 0.85 ? "error" : "process"}
						/>
						<CapacityRow
							label="距滚动重启"
							valueText={`${jobsSinceRestart} / ${maxJobs} 次`}
							percent={(jobsSinceRestart / Math.max(1, maxJobs)) * 100}
						/>
					</div>

					<p className="mt-4 text-xs text-muted-foreground">
						渲染满 {maxJobs} 次或常驻物理内存超过 {maxRssMB} MB 时自动平滑重启。
					</p>
				</Card>

				<Card className="gap-0 rounded-2xl p-6 shadow-xs">
					<h3 className="font-semibold text-base text-foreground">字体与限制</h3>
					<p className="mt-1 text-xs text-muted-foreground">
						中文矢量可选字依赖容器预装字体；超过安全限制的请求直接返回明确错误。
					</p>

					<div className="mt-4 flex flex-wrap gap-2">
						{PREINSTALLED_FONTS.map((font) => (
							<Badge
								key={font}
								tone="ok"
								icon={<Check className="size-3" />}
								className="font-mono text-xs"
							>
								{font}
							</Badge>
						))}
					</div>

					<dl className="mt-5 divide-y divide-border/60 border-t border-border/60 text-xs">
						<div className="flex items-center justify-between gap-4 py-3">
							<dt className="text-muted-foreground">单次硬超时</dt>
							<dd className="font-mono text-foreground">30 s</dd>
						</div>
						<div className="flex items-center justify-between gap-4 py-3">
							<dt className="text-muted-foreground">页数上限</dt>
							<dd className="font-mono text-foreground">10 页</dd>
						</div>
						<div className="flex items-center justify-between gap-4 py-3">
							<dt className="text-muted-foreground">限流 resume-pdf-download</dt>
							<dd className="text-right text-foreground">
								登录 10 次/分 · 匿名 3 次/分（仅计未命中缓存）
							</dd>
						</div>
					</dl>
				</Card>
			</div>

			{/* 3. 底部导出缓存真实占用 */}
			<Card className="gap-0 rounded-2xl p-6 shadow-xs">
				<div className="flex flex-wrap items-baseline gap-2">
					<h3 className="font-semibold text-base text-foreground">导出缓存</h3>
					<span className="font-mono text-xs text-muted-foreground">
						resume_pdf_exports · 磁盘存储
					</span>
				</div>
				<p className="mt-1 text-xs text-muted-foreground">
					按 sha256(内容 + 模板 + 主题 + 脱敏 + 渲染器版本) 寻址；同一键的并发请求由
					singleflight 合并为一次渲染。升级渲染器版本后旧缓存自然失效，不需要手动清空。
				</p>

				<div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
					<MetricTile
						value={(h?.cache_file_count ?? 0).toLocaleString()}
						label="有效缓存文件"
					/>
					<MetricTile value={formatBytes(h?.cache_total_bytes ?? 0)} label="磁盘占用" />
					<MetricTile value="30 天" label="发布版缓存有效期" />
				</div>
			</Card>

			<ConfirmDialog
				open={restartConfirmOpen}
				onOpenChange={setRestartConfirmOpen}
				title="平滑重启 PDF 渲染服务？"
				description="渲染器会等待当前在途导出完成后回收旧 Chromium 进程并拉起新实例，期间新请求将短暂排队，操作会记入审计日志。"
				confirmLabel="确认平滑重启"
				loading={restartMutation.isPending}
				onConfirm={() => void handleConfirmRestart()}
			/>
		</div>
	);
}

function MetricTile({ value, label }: { value: string; label: string }) {
	return (
		<div className="rounded-xl bg-muted/50 px-4 py-3">
			<p className="font-mono font-semibold text-lg text-foreground tabular-nums">{value}</p>
			<p className="mt-0.5 text-xs text-muted-foreground">{label}</p>
		</div>
	);
}

function CapacityRow({
	label,
	valueText,
	percent,
	status = "process",
}: {
	label: string;
	valueText: string;
	percent: number;
	status?: "process" | "success" | "error";
}) {
	return (
		<div className="space-y-1.5">
			<div className="flex items-center justify-between text-xs">
				<span className="text-foreground">{label}</span>
				<span className="font-mono text-muted-foreground tabular-nums">{valueText}</span>
			</div>
			<ProgressBar
				value={Math.min(100, Math.max(0, percent))}
				status={status}
				aria-label={label}
			/>
		</div>
	);
}

function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
	const units = ["B", "KB", "MB", "GB", "TB"];
	let val = bytes;
	let idx = 0;
	while (val >= 1024 && idx < units.length - 1) {
		val /= 1024;
		idx++;
	}
	return idx === 0 ? `${Math.round(val)} B` : `${val.toFixed(1)} ${units[idx]}`;
}

import { formatDate } from "@shared/lib/date";
import { imageUrl } from "@shared/lib/image-url";
import { cn } from "@shared/lib/utils";
import {
	Alert,
	Badge,
	Button,
	iconProps,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@violet/ui";
import {
	AlertTriangle,
	CheckCircle2,
	ChevronLeft,
	ChevronRight,
	FileText,
	Film,
	Music,
	RefreshCw,
	ShieldCheck,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useReconcileMediaReferences } from "../api/mutations";
import { useOrphanPreview } from "../api/queries";
import {
	formatMediaBytes,
	getMediaErrorMessage,
	ORPHAN_STATE_META,
	PROTECTION_WINDOW_OPTIONS,
} from "../lib/format";
import type { OrphanCandidate, OrphanCandidateState } from "../model/types";
import { MediaReferenceDetailCard } from "./MediaReferenceDetailCard";

interface MediaReferencesTabProps {
	/** 是否拥有 media:delete 权限（控制全站核对与删除按钮） */
	canDelete: boolean;
	/** 外部预选的素材 ID（例如从素材库点击「查看引用」跳转） */
	selectedFileId: string | null;
	/** 选中素材变更回调 */
	onSelectFileId: (fileId: string | null) => void;
}

const PREVIEW_PAGE_LIMIT = 20;

/**
 * MediaReferencesTab - 「引用与清理」双栏只读预览工作区
 *
 * 左栏展示全站核对状态、三类孤儿汇总 KPI（可清理 / 保护期内 / 无法判定）、
 * 候选列表与未归一路径提示；右栏展示所选素材的完整持有来源与安全删除入口。
 * 本视图严格只读，不改动内容，也不触发自动或手动永久删除物理文件。
 */
export function MediaReferencesTab({
	canDelete,
	selectedFileId,
	onSelectFileId,
}: MediaReferencesTabProps) {
	const [protectionDays, setProtectionDays] = useState(30);
	const [stateFilter, setStateFilter] = useState<OrphanCandidateState | "">("");
	const [page, setPage] = useState(1);

	const queryParams = useMemo(
		() => ({
			protection_days: protectionDays,
			state: stateFilter,
			page,
			limit: PREVIEW_PAGE_LIMIT,
		}),
		[protectionDays, stateFilter, page],
	);

	const { data, isLoading, isError, error, refetch, isFetching } = useOrphanPreview(queryParams);
	const reconcileMutation = useReconcileMediaReferences();

	// 初次打开且无外部预选时，默认选中首条候选便于右侧立即查看详情
	useEffect(() => {
		if (!selectedFileId && data && data.items.length > 0) {
			const first = data.items[0];
			if (first) {
				onSelectFileId(first.file.id);
			}
		}
	}, [selectedFileId, data, onSelectFileId]);

	const handleReconcile = () => {
		reconcileMutation.mutate(undefined, {
			onSuccess: (audit) => {
				if (audit.status === "completed") {
					toast.success(
						`全站引用核对完成：扫描 ${audit.scanned_files} 个素材，登记 ${audit.total_references} 处引用`,
					);
				} else {
					toast.warning(
						`核对结束（状态：${audit.status}），存在 ${audit.failed_sources.length} 个失败来源，未能升级为可清理`,
					);
				}
			},
			onError: (err) => {
				toast.error(getMediaErrorMessage(err, "触发全站引用核对失败"));
			},
		});
	};

	const toggleStateFilter = (next: OrphanCandidateState) => {
		setStateFilter((prev) => (prev === next ? "" : next));
		setPage(1);
	};

	const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
	const audit = data?.audit ?? null;

	return (
		<div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
			{/* 左栏：孤儿候选与全站核对状态 */}
			<section
				aria-label="孤儿候选预览"
				className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-card p-5 lg:col-span-7"
			>
				{/* 头部操作行 */}
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div className="space-y-1">
						<div className="flex flex-wrap items-center gap-2">
							<h2 className="text-sm font-semibold text-foreground">孤儿候选预览</h2>
							{audit ? (
								<Badge
									tone={
										audit.status === "completed"
											? "ok"
											: audit.status === "partial"
												? "warning"
												: "danger"
									}
								>
									{audit.status === "completed"
										? "已核对"
										: audit.status === "partial"
											? "部分核对"
											: "核对异常"}
								</Badge>
							) : (
								<Badge tone="off">待核对</Badge>
							)}
						</div>
						<p className="text-xs text-muted-foreground">
							{audit?.completed_at
								? `最近核对：${formatDate(audit.completed_at, "slash-date")} · 扫描 ${audit.scanned_files} 个素材，登记 ${audit.total_references} 处引用`
								: "尚未完成全站引用核对，未核对的零引用素材统一归入「无法判定」。"}
						</p>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<Select
							value={String(protectionDays)}
							onValueChange={(v) => {
								setProtectionDays(Number(v) || 30);
								setPage(1);
							}}
						>
							<SelectTrigger className="h-8 w-32 text-xs" aria-label="保护期天数">
								<SelectValue placeholder="保护期" />
							</SelectTrigger>
							<SelectContent>
								{PROTECTION_WINDOW_OPTIONS.map((opt) => (
									<SelectItem key={opt.value} value={opt.value}>
										{opt.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>

						{canDelete ? (
							<Button
								size="sm"
								variant="secondary"
								onClick={handleReconcile}
								disabled={reconcileMutation.isPending}
							>
								<RefreshCw
									{...iconProps(14)}
									className={
										reconcileMutation.isPending ? "animate-spin" : undefined
									}
								/>
								{reconcileMutation.isPending ? "核对中..." : "立即核对"}
							</Button>
						) : null}
					</div>
				</div>

				{/* 只读与无自动永久删除显式说明 */}
				<Alert
					tone="info"
					compact
					title="只读预览：不会改动任何内容或删除文件，当前未启用自动永久删除。"
				/>

				{/* 若最近核对存在失败来源，给出显式告警 */}
				{audit && audit.failed_sources.length > 0 ? (
					<Alert
						tone="warning"
						title={`有 ${audit.failed_sources.length} 个来源核对失败`}
						description={`失败来源：${audit.failed_sources.map((s) => s.source).join("、")}。为避免误删，本次未将零引用素材判为可清理。`}
					/>
				) : null}

				{/* 异常态 */}
				{isError ? (
					<Alert
						tone="danger"
						title="加载孤儿预览失败"
						description={getMediaErrorMessage(
							error,
							"无法获取孤儿候选预览，请稍后重试。",
						)}
						action={{ label: "重试", onClick: () => void refetch() }}
					/>
				) : null}

				{/* 3 项汇总 KPI（点击可按状态筛选） */}
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
					<SummaryKpiCard
						label="可清理"
						count={data?.summary.eligible_count ?? 0}
						bytes={data?.summary.eligible_bytes ?? 0}
						hint={`零引用且超 ${data?.protection_days ?? protectionDays} 天`}
						active={stateFilter === "eligible"}
						tone="ok"
						onClick={() => toggleStateFilter("eligible")}
					/>
					<SummaryKpiCard
						label="保护期内"
						count={data?.summary.protected_count ?? 0}
						bytes={data?.summary.protected_bytes ?? 0}
						hint="零引用，等待保护期满"
						active={stateFilter === "protected"}
						tone="warning"
						onClick={() => toggleStateFilter("protected")}
					/>
					<SummaryKpiCard
						label="无法判定"
						count={data?.summary.undetermined_count ?? 0}
						bytes={data?.summary.undetermined_bytes ?? 0}
						hint="未核对或存在未归一路径"
						active={stateFilter === "undetermined"}
						tone="off"
						onClick={() => toggleStateFilter("undetermined")}
					/>
				</div>

				{/* 当前筛选条 */}
				{stateFilter ? (
					<div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
						<span>当前筛选：{ORPHAN_STATE_META[stateFilter].label}</span>
						<Button
							size="sm"
							variant="ghost"
							className="h-6 px-2 text-xs"
							onClick={() => {
								setStateFilter("");
								setPage(1);
							}}
						>
							查看全部
						</Button>
					</div>
				) : null}

				{/* 候选列表 */}
				{isLoading && !data ? (
					<div className="space-y-2">
						{Array.from({ length: 4 }).map((_, idx) => (
							<div
								key={`orphan-skeleton-${idx}`}
								className="h-16 animate-pulse rounded-md bg-muted"
							/>
						))}
					</div>
				) : data && data.items.length === 0 ? (
					<div className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border py-12 text-center text-muted-foreground">
						<ShieldCheck className="size-6 opacity-40" aria-hidden="true" />
						<p className="text-sm font-medium text-foreground">
							{stateFilter ? "当前分类下暂无候选素材" : "暂无零引用孤儿候选"}
						</p>
						<p className="text-xs">
							{audit
								? "所有已扫描素材均被内容持有，或当前筛选无匹配项。"
								: "可点击「立即核对」完成首次全站引用盘点。"}
						</p>
					</div>
				) : data ? (
					<div className="space-y-3">
						<ul className="max-h-112 space-y-2 overflow-y-auto p-1">
							{data.items.map((candidate) => (
								<OrphanCandidateRow
									key={candidate.file.id}
									candidate={candidate}
									selected={selectedFileId === candidate.file.id}
									onSelect={() => onSelectFileId(candidate.file.id)}
								/>
							))}
						</ul>

						{/* 分页 */}
						{data.total > data.limit ? (
							<div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
								<span>
									共 {data.total} 项 · 第 {data.page} / {totalPages} 页
								</span>
								<div className="flex items-center gap-1.5">
									<Button
										size="sm"
										variant="ghost"
										disabled={page <= 1 || isFetching}
										onClick={() => setPage((p) => Math.max(1, p - 1))}
										aria-label="上一页"
									>
										<ChevronLeft {...iconProps(14)} />
										上一页
									</Button>
									<Button
										size="sm"
										variant="ghost"
										disabled={page >= totalPages || isFetching}
										onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
										aria-label="下一页"
									>
										下一页
										<ChevronRight {...iconProps(14)} />
									</Button>
								</div>
							</div>
						) : null}
					</div>
				) : null}

				{/* 全站未归一路径提示列表 */}
				{data && data.unresolved.length > 0 ? (
					<div className="space-y-2 border-t border-border pt-4">
						<div className="flex items-center justify-between gap-2">
							<h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
								<AlertTriangle
									className="size-3.5 text-muted-foreground"
									aria-hidden="true"
								/>
								未归一路径提示（{data.unresolved.length} 条）
							</h3>
							<span className="text-[11px] text-muted-foreground">
								含外链形式本地路径或无文件表记录的地址
							</span>
						</div>
						<ul className="max-h-48 space-y-1.5 overflow-y-auto p-1">
							{data.unresolved.map((u) => (
								<li
									key={u.id}
									className="flex flex-col gap-1 rounded-md border border-border bg-muted/20 p-2.5 text-xs"
								>
									<div className="flex items-center justify-between gap-2">
										<span className="truncate font-medium text-foreground">
											{u.kind_label} · {u.owner_title}
										</span>
										<div className="flex shrink-0 items-center gap-2">
											{u.candidate_file_id ? (
												<Button
													size="sm"
													variant="ghost"
													className="h-6 px-2 text-xs"
													onClick={() =>
														onSelectFileId(u.candidate_file_id ?? null)
													}
												>
													查看关联素材
												</Button>
											) : null}
											{u.owner_href ? (
												<a
													href={u.owner_href}
													className="rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
												>
													定位来源
												</a>
											) : null}
										</div>
									</div>
									<p className="break-all font-mono text-[11px] text-muted-foreground">
										{u.raw_url}
									</p>
									<p className="text-muted-foreground">{u.reason}</p>
								</li>
							))}
						</ul>
					</div>
				) : null}
			</section>

			{/* 右栏：单素材详情与持有来源 */}
			<div className="min-w-0 lg:col-span-5">
				<MediaReferenceDetailCard
					fileId={selectedFileId}
					canDelete={canDelete}
					onDeleted={(deletedId) => {
						if (selectedFileId === deletedId) {
							onSelectFileId(null);
						}
					}}
				/>
			</div>
		</div>
	);
}

function SummaryKpiCard({
	label,
	count,
	bytes,
	hint,
	active,
	tone,
	onClick,
}: {
	label: string;
	count: number;
	bytes: number;
	hint: string;
	active: boolean;
	tone: "ok" | "warning" | "off";
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			aria-pressed={active}
			onClick={onClick}
			className={cn(
				"flex flex-col items-start gap-1 rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
				active
					? "border-primary bg-primary/5"
					: "border-border bg-background hover:bg-muted/40",
			)}
		>
			<div className="flex w-full items-center justify-between gap-2">
				<Badge tone={tone}>{label}</Badge>
				<span className="text-xs font-medium text-muted-foreground">
					{formatMediaBytes(bytes)}
				</span>
			</div>
			<p className="text-xl font-semibold tabular-nums text-foreground">{count}</p>
			<p className="text-[11px] text-muted-foreground">{hint}</p>
		</button>
	);
}

function OrphanCandidateRow({
	candidate,
	selected,
	onSelect,
}: {
	candidate: OrphanCandidate;
	selected: boolean;
	onSelect: () => void;
}) {
	const { file, state, reason, age_days, remaining_days } = candidate;
	const meta = ORPHAN_STATE_META[state];
	const isImage = file.mime_type.startsWith("image/");
	const isVideo = file.mime_type.startsWith("video/");
	const isAudio = file.mime_type.startsWith("audio/");

	return (
		<li>
			<button
				type="button"
				onClick={onSelect}
				aria-current={selected ? "true" : undefined}
				className={cn(
					"flex w-full items-center gap-3 rounded-md border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
					selected
						? "border-primary bg-primary/5"
						: "border-border bg-background hover:bg-muted/40",
				)}
			>
				{/* 缩略图 */}
				<div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded bg-muted">
					{isImage ? (
						<img
							src={imageUrl(file.url, { thumb: "120x120", format: "webp" })}
							alt=""
							loading="lazy"
							className="size-full object-cover"
						/>
					) : isVideo && file.thumbnail ? (
						<img
							src={`${file.thumbnail}?v=${encodeURIComponent(file.updated_at ?? file.created_at)}`}
							alt=""
							loading="lazy"
							className="size-full object-cover"
						/>
					) : isVideo ? (
						<Film className="size-4 text-muted-foreground" aria-hidden="true" />
					) : isAudio ? (
						<Music className="size-4 text-muted-foreground" aria-hidden="true" />
					) : (
						<FileText className="size-4 text-muted-foreground" aria-hidden="true" />
					)}
				</div>

				{/* 文件名与判定理由 */}
				<div className="min-w-0 flex-1 space-y-0.5">
					<div className="flex items-center gap-2">
						<span className="truncate text-sm font-medium text-foreground">
							{file.original_name}
						</span>
						<Badge tone={meta.tone} className="shrink-0">
							{meta.label}
						</Badge>
					</div>
					<p className="truncate text-xs text-muted-foreground" title={reason}>
						{reason}
					</p>
				</div>

				{/* 大小与保护天数 */}
				<div className="shrink-0 text-right text-xs text-muted-foreground">
					<p className="font-medium tabular-nums text-foreground">
						{formatMediaBytes(file.size)}
					</p>
					<p className="tabular-nums">
						{state === "protected" && remaining_days > 0 ? (
							`余 ${remaining_days} 天`
						) : state === "eligible" ? (
							<span className="inline-flex items-center gap-0.5">
								<CheckCircle2 className="size-3" aria-hidden="true" />满 {age_days}{" "}
								天
							</span>
						) : (
							`已存 ${age_days} 天`
						)}
					</p>
				</div>
			</button>
		</li>
	);
}

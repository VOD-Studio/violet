import { MEDIA_PURPOSE_LABELS } from "@entities/media/model/constants";
import type { MediaPurpose } from "@entities/media/model/types";
import { formatDate } from "@shared/lib/date";
import { imageUrl } from "@shared/lib/image-url";
import { Alert, Badge, Button, ConfirmDialog, iconProps } from "@violet/ui";
import {
	ExternalLink,
	FileText,
	Film,
	Link2,
	Music,
	RefreshCw,
	ShieldAlert,
	Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useAdminDeleteFile } from "../api/mutations";
import { useMediaReferences } from "../api/queries";
import { formatMediaBytes, getMediaErrorMessage, getProtectionBadge } from "../lib/format";

interface MediaReferenceDetailCardProps {
	/** 当前选中待查看的素材 ID；为空时展示引导占位 */
	fileId: string | null;
	/** 是否拥有 media:delete 权限 */
	canDelete: boolean;
	/** 删除成功后通知父组件清理选中态 */
	onDeleted?: (fileId: string) => void;
}

/**
 * MediaReferenceDetailCard - 素材详情与权威持有来源面板
 *
 * 展示单个素材的基础预览、全部权威持有来源（含草稿/已发布/历史版本保护徽章与跳转链接）、
 * 关联的未归一路径提示，以及受引用保护的安全删除操作。
 */
export function MediaReferenceDetailCard({
	fileId,
	canDelete,
	onDeleted,
}: MediaReferenceDetailCardProps) {
	const [confirmOpen, setConfirmOpen] = useState(false);
	const { data, isLoading, isError, error, refetch, isFetching } = useMediaReferences(fileId);
	const deleteMutation = useAdminDeleteFile();

	if (!fileId) {
		return (
			<section
				aria-label="素材详情与持有来源"
				className="flex min-h-80 flex-col items-center justify-center gap-2 rounded-lg border border-border bg-card p-6 text-center text-muted-foreground"
			>
				<Link2 className="size-6 opacity-40" aria-hidden="true" />
				<p className="text-sm font-medium text-foreground">未选择素材</p>
				<p className="max-w-xs text-xs">
					从左侧孤儿候选列表或素材库中点选一条素材，即可查看它的完整持有来源与安全删除判定。
				</p>
			</section>
		);
	}

	if (isLoading && !data) {
		return (
			<section
				aria-label="素材详情与持有来源"
				className="space-y-4 rounded-lg border border-border bg-card p-5"
			>
				<div className="h-44 animate-pulse rounded-md bg-muted" />
				<div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
				<div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
				<div className="space-y-2 pt-2">
					<div className="h-12 animate-pulse rounded-md bg-muted" />
					<div className="h-12 animate-pulse rounded-md bg-muted" />
				</div>
			</section>
		);
	}

	if (isError || !data) {
		return (
			<section
				aria-label="素材详情与持有来源"
				className="space-y-4 rounded-lg border border-border bg-card p-5"
			>
				<Alert
					tone="danger"
					title="加载素材引用详情失败"
					description={getMediaErrorMessage(
						error,
						"无法获取该素材的持有来源，请稍后重试。",
					)}
					action={{ label: "重试", onClick: () => void refetch() }}
				/>
			</section>
		);
	}

	const { file, references, unresolved, can_delete, delete_block_reason } = data;
	const isImage = file.mime_type.startsWith("image/");
	const isVideo = file.mime_type.startsWith("video/");
	const isAudio = file.mime_type.startsWith("audio/");
	const purposeLabel = MEDIA_PURPOSE_LABELS[file.purpose as MediaPurpose] ?? file.purpose;
	const dimensions = file.width && file.height ? `${file.width} × ${file.height}` : undefined;

	const handleConfirmDelete = () => {
		deleteMutation.mutate(file.id, {
			onSuccess: () => {
				toast.success(`已将「${file.original_name}」标记为软删除`);
				setConfirmOpen(false);
				onDeleted?.(file.id);
			},
			onError: (err) => {
				toast.error(getMediaErrorMessage(err, "删除失败"));
				setConfirmOpen(false);
				void refetch();
			},
		});
	};

	return (
		<section
			aria-label="素材详情与持有来源"
			className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5"
		>
			{/* 头部：标题 + 刷新 */}
			<div className="flex items-center justify-between gap-2">
				<h2 className="text-sm font-semibold text-foreground">素材详情与持有来源</h2>
				<Button
					size="sm"
					variant="ghost"
					onClick={() => void refetch()}
					disabled={isFetching}
					aria-label="刷新引用详情"
				>
					<RefreshCw
						{...iconProps(14)}
						className={isFetching ? "animate-spin" : undefined}
					/>
					刷新
				</Button>
			</div>

			{/* 素材预览与元信息 */}
			<div className="overflow-hidden rounded-md border border-border bg-muted/40">
				<div className="flex h-44 w-full items-center justify-center bg-muted">
					{isImage ? (
						<img
							src={imageUrl(file.url, { thumb: "600x400", format: "webp" })}
							alt={file.alt_text || file.original_name}
							className="size-full object-contain"
						/>
					) : isVideo && file.thumbnail ? (
						<img
							src={`${file.thumbnail}?v=${encodeURIComponent(file.updated_at ?? file.created_at)}`}
							alt={file.alt_text || file.original_name}
							className="size-full object-contain"
						/>
					) : (
						<div className="flex flex-col items-center gap-1.5 text-muted-foreground">
							{isVideo ? (
								<Film className="size-7" aria-hidden="true" />
							) : isAudio ? (
								<Music className="size-7" aria-hidden="true" />
							) : (
								<FileText className="size-7" aria-hidden="true" />
							)}
							<span className="text-xs">{file.mime_type}</span>
						</div>
					)}
				</div>

				<div className="space-y-2 border-t border-border bg-card p-3">
					<div className="flex items-start justify-between gap-2">
						<p className="break-all text-sm font-medium text-foreground">
							{file.original_name}
						</p>
						<Badge tone="neutral" className="shrink-0">
							{purposeLabel}
						</Badge>
					</div>
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
						<span>{formatMediaBytes(file.size)}</span>
						{dimensions ? <span>{dimensions}</span> : null}
						<span>上传于 {formatDate(file.created_at, "slash-date")}</span>
						<span>
							{file.ref_verified_at
								? `核对于 ${formatDate(file.ref_verified_at, "slash-date")}`
								: "尚未完成全站核对"}
						</span>
					</div>
					<p
						className="truncate font-mono text-[11px] text-muted-foreground"
						title={file.url}
					>
						{file.url}
					</p>
				</div>
			</div>

			{/* 持有来源列表 */}
			<div className="space-y-2">
				<div className="flex items-center justify-between">
					<h3 className="text-xs font-semibold text-foreground">
						持有来源（{references.length} 处）
					</h3>
					{references.length > 0 ? (
						<Badge tone="warning">受引用保护</Badge>
					) : (
						<Badge tone="neutral">无活跃持有</Badge>
					)}
				</div>

				{references.length > 0 ? (
					<ul className="max-h-64 space-y-2 overflow-y-auto p-1">
						{references.map((ref) => {
							const prot = getProtectionBadge(ref.protection);
							return (
								<li
									key={ref.id}
									className="flex flex-col gap-1.5 rounded-md border border-border bg-background p-3"
								>
									<div className="flex items-start justify-between gap-2">
										<div className="min-w-0 flex-1">
											{ref.owner_href ? (
												<a
													href={ref.owner_href}
													className="inline-flex max-w-full items-center gap-1 rounded text-sm font-medium text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
												>
													<span className="truncate">
														{ref.owner_title}
													</span>
													<ExternalLink
														className="size-3.5 shrink-0"
														aria-hidden="true"
													/>
												</a>
											) : (
												<p className="truncate text-sm font-medium text-foreground">
													{ref.owner_title}
												</p>
											)}
											<p className="text-xs text-muted-foreground">
												{ref.kind_label} · 字段{" "}
												<span className="font-mono">{ref.field}</span>
											</p>
										</div>
										<Badge tone={prot.tone} className="shrink-0">
											{prot.label}
										</Badge>
									</div>
								</li>
							);
						})}
					</ul>
				) : (
					<div className="rounded-md border border-dashed border-border bg-muted/20 p-3 text-xs text-muted-foreground">
						<p>当前未登记任何内容持有此素材。</p>
						{file.last_dereferenced_at ? (
							<p className="mt-1">
								最近解除引用：{formatDate(file.last_dereferenced_at, "slash-date")}
								{file.last_dereferenced_reason
									? `（${file.last_dereferenced_reason}）`
									: ""}
							</p>
						) : null}
					</div>
				)}
			</div>

			{/* 关联未归一路径提示 */}
			{unresolved.length > 0 ? (
				<div className="space-y-2">
					<h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
						<ShieldAlert
							className="size-3.5 text-muted-foreground"
							aria-hidden="true"
						/>
						疑似关联的未归一路径（{unresolved.length} 处）
					</h3>
					<ul className="max-h-40 space-y-1.5 overflow-y-auto p-1">
						{unresolved.map((u) => (
							<li
								key={u.id}
								className="rounded-md border border-border bg-muted/30 p-2.5 text-xs"
							>
								<div className="flex items-center justify-between gap-2">
									<span className="truncate font-medium text-foreground">
										{u.kind_label}：{u.owner_title}
									</span>
									{u.owner_href ? (
										<a
											href={u.owner_href}
											className="shrink-0 rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
										>
											前往查看
										</a>
									) : null}
								</div>
								<p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">
									{u.raw_url}
								</p>
								<p className="mt-0.5 text-muted-foreground">{u.reason}</p>
							</li>
						))}
					</ul>
				</div>
			) : null}

			{/* 删除判定与操作区 */}
			<div className="space-y-3 border-t border-border pt-3">
				{!can_delete ? (
					<Alert
						tone="warning"
						title="当前禁止删除"
						description={
							delete_block_reason ||
							"该素材仍被内容持有或尚未满足安全删除条件，请先解除引用后再试。"
						}
					/>
				) : (
					<Alert
						tone="info"
						compact
						title="普通删除仅将素材标记为软删除并保留物理文件，不立即永久删除。"
					/>
				)}

				{canDelete ? (
					<div className="flex justify-end">
						<Button
							size="sm"
							variant="destructive"
							disabled={!can_delete || deleteMutation.isPending}
							onClick={() => setConfirmOpen(true)}
						>
							<Trash2 {...iconProps(14)} />
							删除素材
						</Button>
					</div>
				) : null}
			</div>

			<ConfirmDialog
				open={confirmOpen}
				onOpenChange={setConfirmOpen}
				title="软删除素材"
				description={`确定删除「${file.original_name}」吗？删除后将标记为软删除状态并从素材库隐藏，物理文件会继续保留。`}
				confirmLabel="确认删除"
				loading={deleteMutation.isPending}
				onConfirm={handleConfirmDelete}
			/>
		</section>
	);
}

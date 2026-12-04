import {
	useAdminPublicResumes,
	useAdminResumeRendererHealth,
	useAdminResumeSettings,
	useAdminUnpublishResume,
	useUpdateAdminResumeSettings,
} from "@entities/resume/api/queries";
import { getResumeTemplateName, resumeErrorMessage } from "@entities/resume/model/helpers";
import type { ResumeAdminPublicDTO } from "@entities/resume/model/types";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { Link } from "@tanstack/react-router";
import {
	Badge,
	Button,
	Card,
	DataTable,
	type DataTableColumn,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Empty,
	Input,
	NumberInput,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Skeleton,
	Textarea,
} from "@violet/ui";
import { ExternalLink, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

const UNBOUND_SENTINEL = "__none__";

const TAKEDOWN_PRESET_REASONS = [
	"包含敏感个人隐私信息",
	"广告引流或违规推广",
	"冒用他人身份或经历",
	"其他违反站点规范的内容",
] as const;

function formatPublishedAt(iso?: string | null): string {
	if (!iso) return "—";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "—";
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	const h = String(d.getHours()).padStart(2, "0");
	const min = String(d.getMinutes()).padStart(2, "0");
	return `${d.getFullYear()}.${m}.${day} ${h}:${min}`;
}

/**
 * 后台简历治理页（/admin/resumes）。
 *
 * - `resume:view`：查看站点默认 `/resume` 绑定、单用户配额与全站公开主简历列表；
 * - `resume:manage`：更新治理配置、按原因紧急下架违规公开简历（写审计日志）。
 */
export function AdminResumesPage() {
	const canView = useHasPermission("resume:view");
	const canManage = useHasPermission("resume:manage");

	if (!canView) {
		return <Empty title="无权访问简历治理" description="当前账号缺少 resume:view 权限。" />;
	}

	return <AdminResumesContent canManage={canManage} />;
}

function AdminResumesContent({ canManage }: { canManage: boolean }) {
	const [search, setSearch] = useState("");
	const settingsQuery = useAdminResumeSettings(true);
	const rendererHealthQuery = useAdminResumeRendererHealth(true);
	const allPublicQuery = useAdminPublicResumes({ page: 1, limit: 100 }, true);

	const baseQuery = useMemo(() => ({ q: search.trim() || undefined }), [search]);
	const {
		data: paged,
		isLoading: listLoading,
		error: listError,
		refetch: refetchList,
		pagination,
		setPage,
	} = usePagedQuery(useAdminPublicResumes, baseQuery, { initialPageSize: 20 });

	const updateSettingsMutation = useUpdateAdminResumeSettings();
	const unpublishMutation = useAdminUnpublishResume();

	const [defaultUsername, setDefaultUsername] = useState("");
	const [maxPerUser, setMaxPerUser] = useState(10);
	const [unpublishTarget, setUnpublishTarget] = useState<ResumeAdminPublicDTO | null>(null);
	const [selectedReason, setSelectedReason] = useState<string>("");
	const [extraNote, setExtraNote] = useState("");

	const savedDefaultUsername = settingsQuery.data?.default_username ?? "";
	const savedMaxPerUser = settingsQuery.data?.max_per_user ?? 10;

	useEffect(() => {
		if (!settingsQuery.data) return;
		setDefaultUsername(settingsQuery.data.default_username);
		setMaxPerUser(settingsQuery.data.max_per_user);
	}, [settingsQuery.data]);

	const bindingDirty = defaultUsername.trim() !== savedDefaultUsername;
	const quotaDirty = maxPerUser !== savedMaxPerUser;

	const candidateOptions = useMemo(() => {
		const map = new Map<
			string,
			{ username: string; displayName: string; resumeTitle: string }
		>();
		for (const item of allPublicQuery.data?.data ?? []) {
			if (item.owner.username && !map.has(item.owner.username)) {
				map.set(item.owner.username, {
					username: item.owner.username,
					displayName: item.owner.display_name || item.owner.username,
					resumeTitle: item.title,
				});
			}
		}
		if (defaultUsername && !map.has(defaultUsername)) {
			map.set(defaultUsername, {
				username: defaultUsername,
				displayName: `@${defaultUsername}`,
				resumeTitle: "暂未公开主简历",
			});
		}
		return Array.from(map.values());
	}, [allPublicQuery.data?.data, defaultUsername]);

	const handleSaveBinding = async () => {
		try {
			await updateSettingsMutation.mutateAsync({
				default_username: defaultUsername.trim(),
				max_per_user: savedMaxPerUser,
			});
			toast.success(
				defaultUsername.trim()
					? `站点 /resume 已指向 @${defaultUsername.trim()}`
					: "已取消站点 /resume 绑定",
			);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "保存站点入口失败"));
		}
	};

	const handleSaveQuota = async () => {
		const clamped = Math.max(1, Math.min(100, Math.round(maxPerUser || 1)));
		try {
			await updateSettingsMutation.mutateAsync({
				default_username: savedDefaultUsername,
				max_per_user: clamped,
			});
			setMaxPerUser(clamped);
			toast.success(`每人份数上限已更新为 ${clamped} 份`);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "保存配额失败"));
		}
	};

	const handleConfirmUnpublish = async () => {
		if (!unpublishTarget) return;
		const parts = [selectedReason.trim(), extraNote.trim()].filter(Boolean);
		const reason = parts.join("：");
		if (!reason) {
			toast.error("请选择或填写下架原因");
			return;
		}
		try {
			await unpublishMutation.mutateAsync({
				id: unpublishTarget.id,
				reason,
			});
			toast.success(`已下架「${unpublishTarget.title}」，操作已记入审计日志`);
			setUnpublishTarget(null);
			setSelectedReason("");
			setExtraNote("");
		} catch (err) {
			toast.error(resumeErrorMessage(err, "下架失败"));
		}
	};

	const columns = useMemo<DataTableColumn<ResumeAdminPublicDTO>[]>(
		() => [
			{
				key: "owner",
				header: "成员",
				hideable: false,
				width: "210px",
				cell: (row) => (
					<div className="flex min-w-0 items-center gap-2.5">
						{row.owner.avatar_url ? (
							<img
								src={row.owner.avatar_url}
								alt=""
								className="size-7 shrink-0 rounded-full object-cover"
							/>
						) : (
							<span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-muted font-medium text-xs">
								{(row.owner.display_name || row.owner.username || "U").slice(0, 1)}
							</span>
						)}
						<div className="min-w-0">
							<p className="truncate font-medium text-sm leading-tight">
								{row.owner.display_name || row.owner.username}
							</p>
							<p className="truncate font-mono text-xs text-muted-foreground">
								@{row.owner.username}
							</p>
						</div>
					</div>
				),
			},
			{
				key: "title",
				header: "简历",
				hideable: false,
				ellipsis: true,
				cell: (row) => {
					const isSiteDefault =
						Boolean(savedDefaultUsername) &&
						row.owner.username === savedDefaultUsername;
					return (
						<div className="flex min-w-0 items-center gap-2">
							<span className="truncate font-medium">{row.title}</span>
							{isSiteDefault && (
								<Badge tone="accent" className="shrink-0 font-mono text-[11px]">
									/resume
								</Badge>
							)}
						</div>
					);
				},
			},
			{
				key: "template_id",
				header: "模板",
				width: "120px",
				cell: (row) => (
					<Badge tone="neutral">{getResumeTemplateName(row.template_id)}</Badge>
				),
			},
			{
				key: "locale",
				header: "语言",
				width: "96px",
				cell: (row) => (
					<Badge tone="neutral" className="font-mono text-[11px]">
						{row.locale}
					</Badge>
				),
			},
			{
				key: "published_at",
				header: "发布时间",
				width: "156px",
				cell: (row) => (
					<span className="font-mono text-xs text-muted-foreground">
						{formatPublishedAt(row.published_at)}
					</span>
				),
			},
			{
				key: "actions",
				header: "操作",
				align: "right",
				sticky: "right",
				hideable: false,
				stopClickPropagation: true,
				width: "160px",
				cell: (row) => (
					<div className="inline-flex items-center justify-end gap-1.5">
						{row.owner.username && (
							<Button variant="ghost" size="sm" asChild>
								<Link
									to="/users/$username/resume"
									params={{ username: row.owner.username }}
								>
									<ExternalLink className="size-3.5" />
									查看
								</Link>
							</Button>
						)}
						{canManage && (
							<Button
								variant="destructive"
								size="sm"
								onClick={() => {
									setUnpublishTarget(row);
									setSelectedReason("");
									setExtraNote("");
								}}
							>
								<ShieldAlert className="size-3.5" />
								下架
							</Button>
						)}
					</div>
				),
			},
		],
		[canManage, savedDefaultUsername],
	);

	const rows = paged?.data ?? [];
	const totalPublic = allPublicQuery.data?.pagination?.total ?? paged?.pagination?.total ?? 0;

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-5">
			{/* 顶部三栏配置与服务状态卡片（站点 /resume 入口 + 单用户份数上限 + PDF 渲染服务健康） */}
			<div className="grid shrink-0 grid-cols-1 gap-4 lg:grid-cols-3">
				<Card className="gap-0 rounded-2xl p-5 shadow-xs">
					<div className="flex items-baseline gap-2">
						<h2 className="font-semibold text-base">站点简历入口</h2>
						<span className="font-mono text-xs text-muted-foreground">/resume</span>
					</div>
					<p className="mt-1 text-xs text-muted-foreground">
						访客打开站点 /resume
						时展示所选成员的公开主简历，只列出已有公开主简历的成员。
					</p>

					{settingsQuery.isLoading ? (
						<Skeleton className="mt-4 h-10 w-full" />
					) : (
						<div className="mt-4 space-y-3">
							<Select
								disabled={!canManage}
								value={defaultUsername || UNBOUND_SENTINEL}
								onValueChange={(val) =>
									setDefaultUsername(val === UNBOUND_SENTINEL ? "" : val)
								}
							>
								<SelectTrigger aria-label="选择站点 /resume 绑定成员">
									<SelectValue placeholder="选择已有公开主简历的成员" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value={UNBOUND_SENTINEL}>
										不绑定（访问 /resume 显示未公开）
									</SelectItem>
									{candidateOptions.map((opt) => (
										<SelectItem key={opt.username} value={opt.username}>
											{opt.displayName} (@{opt.username}) · {opt.resumeTitle}
										</SelectItem>
									))}
								</SelectContent>
							</Select>

							{canManage && bindingDirty && (
								<div className="flex items-center justify-end gap-2">
									<Button
										size="sm"
										variant="secondary"
										disabled={updateSettingsMutation.isPending}
										onClick={() => setDefaultUsername(savedDefaultUsername)}
									>
										还原
									</Button>
									<Button
										size="sm"
										disabled={updateSettingsMutation.isPending}
										onClick={handleSaveBinding}
									>
										{updateSettingsMutation.isPending ? "保存中..." : "保存"}
									</Button>
								</div>
							)}
						</div>
					)}
				</Card>

				<Card className="gap-0 rounded-2xl p-5 shadow-xs">
					<h2 className="font-semibold text-base">每人份数上限</h2>
					<p className="mt-1 text-xs text-muted-foreground">
						成员在「我的简历」里最多能建几份（1–100），下调不影响已有简历。
					</p>

					{settingsQuery.isLoading ? (
						<Skeleton className="mt-4 h-10 w-full" />
					) : (
						<div className="mt-4 space-y-3">
							<div className="flex flex-wrap items-center gap-3">
								<NumberInput
									aria-label="每人份数上限"
									min={1}
									max={100}
									step={1}
									allowEmpty={false}
									controls="sides"
									trailing="份"
									disabled={!canManage}
									value={maxPerUser}
									onValueCommit={(val) => {
										if (val !== null) setMaxPerUser(val);
									}}
									onChange={(e) => {
										const n = Number(e.target.value);
										if (Number.isFinite(n)) setMaxPerUser(n);
									}}
									classNames={{ control: "w-44" }}
								/>

								{canManage && quotaDirty && (
									<div className="ml-auto flex items-center gap-2">
										<Button
											size="sm"
											variant="secondary"
											disabled={updateSettingsMutation.isPending}
											onClick={() => setMaxPerUser(savedMaxPerUser)}
										>
											还原
										</Button>
										<Button
											size="sm"
											disabled={updateSettingsMutation.isPending}
											onClick={handleSaveQuota}
										>
											{updateSettingsMutation.isPending
												? "保存中..."
												: "保存"}
										</Button>
									</div>
								)}
							</div>
							<p className="text-xs text-muted-foreground">
								当前全站共有{" "}
								<span className="font-mono text-foreground">{totalPublic}</span>{" "}
								份公开主简历
							</p>
						</div>
					)}
				</Card>

				<Card className="gap-0 rounded-2xl p-5 shadow-xs">
					<div className="flex items-center justify-between gap-2">
						<h2 className="font-semibold text-base">PDF 渲染服务</h2>
						<Button
							size="sm"
							variant="ghost"
							aria-label="刷新 PDF 渲染服务状态"
							disabled={rendererHealthQuery.isFetching}
							onClick={() => void rendererHealthQuery.refetch()}
						>
							<RefreshCw
								className={
									rendererHealthQuery.isFetching
										? "size-3.5 animate-spin"
										: "size-3.5"
								}
							/>
						</Button>
					</div>
					<p className="mt-1 text-xs text-muted-foreground">
						独立内网 Chromium 无头渲染容器（resume-renderer）实时状态。
					</p>

					{rendererHealthQuery.isLoading ? (
						<Skeleton className="mt-4 h-16 w-full" />
					) : rendererHealthQuery.data ? (
						<div className="mt-4 space-y-2.5">
							<div className="flex flex-wrap items-center gap-2">
								{!rendererHealthQuery.data.configured ? (
									<Badge tone="neutral">未配置</Badge>
								) : rendererHealthQuery.data.healthy ? (
									<Badge tone="ok">在线可用</Badge>
								) : (
									<Badge tone="danger">服务异常</Badge>
								)}
								{rendererHealthQuery.data.renderer_version && (
									<Badge tone="neutral" className="font-mono text-[11px]">
										v{rendererHealthQuery.data.renderer_version}
									</Badge>
								)}
								{rendererHealthQuery.data.configured &&
									rendererHealthQuery.data.healthy && (
										<span className="font-mono text-xs text-muted-foreground">
											Chromium{" "}
											{rendererHealthQuery.data.browser_connected
												? "已常驻"
												: "待命"}
										</span>
									)}
							</div>

							{rendererHealthQuery.data.configured &&
							rendererHealthQuery.data.healthy ? (
								<div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/50 px-3 py-2 font-mono text-xs">
									<div>
										<span className="block text-[11px] text-muted-foreground">
											并发/排队
										</span>
										<span>
											{rendererHealthQuery.data.active_jobs}/
											{rendererHealthQuery.data.max_concurrent} ·{" "}
											{rendererHealthQuery.data.queued_jobs}
										</span>
									</div>
									<div>
										<span className="block text-[11px] text-muted-foreground">
											累计渲染
										</span>
										<span>{rendererHealthQuery.data.total_rendered}</span>
									</div>
									<div>
										<span className="block text-[11px] text-muted-foreground">
											内存占用
										</span>
										<span>{rendererHealthQuery.data.rss_mb} MB</span>
									</div>
								</div>
							) : (
								<p className="text-xs text-muted-foreground">
									{rendererHealthQuery.data.message ||
										"未配置 RESUME_PDF_RENDERER_URL 时前端将自动退回浏览器打印。"}
								</p>
							)}
						</div>
					) : (
						<p className="mt-4 text-xs text-muted-foreground">
							暂无法读取渲染服务状态。
						</p>
					)}
				</Card>
			</div>

			{/* 公开中的简历数据表格（遵循 admin-data-table 高度链） */}
			<div className="flex min-h-0 flex-1 flex-col">
				<DataTable
					caption="全站公开主简历"
					columns={columns}
					data={rows}
					keyExtractor={(row) => row.id}
					loading={listLoading}
					error={listError instanceof Error ? listError : null}
					onRetry={() => void refetchList()}
					pagination={pagination}
					filtered={Boolean(search.trim())}
					emptyTitle="暂无公开主简历"
					emptyDescription="目前还没有成员将简历设为公开主简历，系统不会访问用户的私有草稿。"
					filteredTitle="没有匹配的公开简历"
					filteredDescription="试试换个标题或用户名关键词。"
					filteredAction={
						<Button
							size="sm"
							variant="secondary"
							onClick={() => {
								setSearch("");
								setPage(1);
							}}
						>
							清空筛选
						</Button>
					}
					toolbar={
						<div className="flex w-full flex-wrap items-center justify-between gap-3">
							<div className="flex items-baseline gap-2">
								<h2 className="font-semibold text-base">公开中的简历</h2>
								<span className="font-mono text-xs text-muted-foreground">
									{paged?.pagination?.total ?? 0} 份
								</span>
							</div>
							<div className="w-full sm:w-64">
								<Input
									leading={<Search className="size-4" />}
									clearable
									aria-label="搜索公开主简历"
									placeholder="搜索标题或用户名..."
									value={search}
									onChange={(e) => {
										setSearch(e.target.value);
										setPage(1);
									}}
									onClear={() => {
										setSearch("");
										setPage(1);
									}}
								/>
							</div>
						</div>
					}
				/>
			</div>

			{/* 紧急下架对话框 */}
			<Dialog
				open={Boolean(unpublishTarget)}
				onOpenChange={(open) => {
					if (!open) setUnpublishTarget(null);
				}}
			>
				<DialogContent size="md">
					<DialogHeader>
						<DialogTitle>下架「{unpublishTarget?.title}」</DialogTitle>
						<DialogDescription>
							下架后公开页立即停用并清除主简历标记，操作人与原因会写入审计日志。
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-4 py-2">
						<div className="space-y-2">
							<p className="font-medium text-xs text-muted-foreground">常见原因</p>
							<div className="flex flex-wrap gap-1.5">
								{TAKEDOWN_PRESET_REASONS.map((preset) => {
									const active = selectedReason === preset;
									return (
										<button
											key={preset}
											type="button"
											aria-pressed={active}
											onClick={() => setSelectedReason(active ? "" : preset)}
											className={`rounded-full px-3 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
												active
													? "bg-foreground text-background"
													: "bg-muted text-muted-foreground hover:text-foreground"
											}`}
										>
											{preset}
										</button>
									);
								})}
							</div>
						</div>

						<div className="space-y-1.5">
							<label htmlFor="unpublish-note" className="font-medium text-sm">
								补充说明（记入审计日志）
							</label>
							<Textarea
								id="unpublish-note"
								rows={3}
								placeholder="例如：简历正文包含站外广告或敏感信息"
								value={extraNote}
								onChange={(e) => setExtraNote(e.target.value)}
							/>
						</div>
					</div>

					<DialogFooter>
						<Button variant="secondary" onClick={() => setUnpublishTarget(null)}>
							取消
						</Button>
						<Button
							variant="destructive"
							disabled={
								unpublishMutation.isPending ||
								(!selectedReason.trim() && !extraNote.trim())
							}
							onClick={handleConfirmUnpublish}
						>
							{unpublishMutation.isPending ? "处理中..." : "确认下架"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}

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
import {
	Avatar,
	Badge,
	Button,
	Card,
	DataTable,
	type DataTableColumn,
	Dialog,
	DialogBody,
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
	Tabs,
	TabsContent,
	TabsCount,
	TabsList,
	TabsTrigger,
	Textarea,
} from "@violet/ui";
import { Search, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AdminAuditTab } from "./AdminAuditTab";
import { AdminMemberDetailSheet } from "./AdminMemberDetailSheet";
import { AdminRendererTab } from "./AdminRendererTab";

const UNBOUND_SENTINEL = "__none__";

const TAKEDOWN_PRESET_REASONS = [
	"包含敏感个人隐私信息",
	"广告引流或违规推广",
	"冒用他人身份或经历",
	"其他违反站点规范的内容",
] as const;

interface UnpublishTarget {
	id: string;
	title: string;
	activeShareCount: number;
}

function formatPublishedDate(iso?: string | null): string {
	if (!iso) return "—";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "—";
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	return `${m}.${day}`;
}

/**
 * 后台简历治理页（`/admin/resumes`，对齐 UED `AdminResumes` 三标签架构）。
 *
 * - `成员`：站点 `/resume` 入口绑定、默认份数上限、公开主简历列表与右侧成员详情抽屉；
 * - `渲染服务`：独立无头 PDF 渲染服务健康度、实例容量、缓存占用与平滑重启；
 * - `审计记录`：复用全站操作日志查看 `resource_type=resume` 的不可删除治理记录。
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
	const [activeTab, setActiveTab] = useState("members");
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
	const [detailUserId, setDetailUserId] = useState<string | null>(null);
	const [unpublishTarget, setUnpublishTarget] = useState<UnpublishTarget | null>(null);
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

	const totalActiveShares = useMemo(
		() =>
			(allPublicQuery.data?.data ?? []).reduce(
				(sum, item) => sum + (item.active_share_count ?? 0),
				0,
			),
		[allPublicQuery.data?.data],
	);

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
			toast.success(`默认份数上限已更新为 ${clamped} 份`);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "保存配额失败"));
		}
	};

	const openUnpublishDialog = useCallback((target: UnpublishTarget) => {
		setUnpublishTarget(target);
		setSelectedReason("");
		setExtraNote("");
	}, []);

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
			toast.success(
				unpublishTarget.activeShareCount > 0
					? `已下架「${unpublishTarget.title}」并停用其 ${unpublishTarget.activeShareCount} 条私密链接，操作已记入审计日志`
					: `已下架「${unpublishTarget.title}」，操作已记入审计日志`,
			);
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
				cell: (row) => {
					const name = row.owner.display_name || row.owner.username || "成员";
					return (
						<div className="flex min-w-0 items-center gap-2.5">
							<Avatar
								size={32}
								src={row.owner.avatar_url || undefined}
								name={name}
								alt={name}
							/>
							<div className="min-w-0">
								<p className="truncate font-medium text-sm leading-tight text-foreground">
									{name}
								</p>
								<p className="truncate font-mono text-xs text-muted-foreground">
									@{row.owner.username}
								</p>
							</div>
						</div>
					);
				},
			},
			{
				key: "title",
				header: "公开主简历",
				hideable: false,
				ellipsis: true,
				cell: (row) => {
					const isSiteDefault =
						Boolean(savedDefaultUsername) &&
						row.owner.username === savedDefaultUsername;
					return (
						<div className="min-w-0 space-y-0.5">
							<div className="flex min-w-0 items-center gap-2">
								<span className="truncate font-medium text-sm text-foreground">
									{row.title}
								</span>
								{isSiteDefault && (
									<Badge tone="accent" className="shrink-0 font-mono text-[11px]">
										/resume
									</Badge>
								)}
							</div>
							<p className="truncate text-xs text-muted-foreground">
								{getResumeTemplateName(row.template_id)} ·{" "}
								{formatPublishedDate(row.published_at)} 发布
								{!row.public_allow_pdf ? " · 仅在线" : ""}
							</p>
						</div>
					);
				},
			},
			{
				key: "active_share_count",
				header: "私密链接",
				width: "110px",
				cell: (row) => (
					<span className="font-mono text-xs text-foreground tabular-nums">
						{row.active_share_count ?? 0} 条有效
					</span>
				),
			},
			{
				key: "share_stats",
				header: "短链浏览 · 下载",
				width: "136px",
				cell: (row) => (
					<span className="font-mono text-xs text-muted-foreground tabular-nums">
						{row.share_view_count ?? 0} · {row.share_download_count ?? 0}
					</span>
				),
			},
			{
				key: "status",
				header: "状态",
				width: "100px",
				cell: () => <Badge tone="ok">公开中</Badge>,
			},
			{
				key: "actions",
				header: "",
				align: "right",
				sticky: "right",
				hideable: false,
				stopClickPropagation: true,
				width: "148px",
				cell: (row) => (
					<div className="inline-flex items-center justify-end gap-1.5">
						{canManage && (
							<Button
								variant="ghost"
								size="sm"
								className="text-destructive hover:text-destructive"
								onClick={() =>
									openUnpublishDialog({
										id: row.id,
										title: row.title,
										activeShareCount: row.active_share_count ?? 0,
									})
								}
							>
								下架
							</Button>
						)}
						<Button
							variant="secondary"
							size="sm"
							onClick={() => setDetailUserId(row.owner_id)}
						>
							详情
						</Button>
					</div>
				),
			},
		],
		[canManage, openUnpublishDialog, savedDefaultUsername],
	);

	const rows = paged?.data ?? [];
	const totalPublic = allPublicQuery.data?.pagination?.total ?? paged?.pagination?.total ?? 0;
	const renderer = rendererHealthQuery.data;

	return (
		<Tabs
			value={activeTab}
			onValueChange={setActiveTab}
			className="flex min-h-0 flex-1 flex-col gap-5"
		>
			{/* 顶栏：三标签 + 右侧全站实时状态汇总 */}
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
				<TabsList>
					<TabsTrigger value="members">
						成员
						<TabsCount>{totalPublic}</TabsCount>
					</TabsTrigger>
					<TabsTrigger value="renderer">渲染服务</TabsTrigger>
					<TabsTrigger value="audit">审计记录</TabsTrigger>
				</TabsList>

				<div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
					<span>
						<strong className="font-mono font-semibold text-foreground tabular-nums">
							{totalPublic}
						</strong>{" "}
						份公开主简历
					</span>
					<span>
						<strong className="font-mono font-semibold text-foreground tabular-nums">
							{totalActiveShares}
						</strong>{" "}
						条私密链接有效
					</span>
					<button
						type="button"
						onClick={() => setActiveTab("renderer")}
						className="inline-flex items-center gap-1.5 rounded-full bg-muted/70 px-2.5 py-1 transition-colors hover:bg-muted"
					>
						<span
							aria-hidden="true"
							className={`size-1.5 rounded-full ${
								!renderer?.configured
									? "bg-muted-foreground/60"
									: renderer.healthy
										? "bg-success"
										: "bg-destructive"
							}`}
						/>
						<span className="text-foreground">
							渲染{" "}
							{!renderer?.configured ? "未配置" : renderer.healthy ? "正常" : "异常"}
						</span>
					</button>
				</div>
			</div>

			{/* Tab 1: 成员 */}
			<TabsContent value="members" className="mt-0 flex min-h-0 flex-1 flex-col gap-5">
				{/* 顶部两栏治理配置卡片 */}
				<div className="grid shrink-0 grid-cols-1 gap-4 lg:grid-cols-2">
					<Card className="gap-0 rounded-2xl p-5 shadow-xs">
						<div className="flex items-baseline gap-2">
							<h2 className="font-semibold text-base">站点简历入口</h2>
							<span className="font-mono text-xs text-muted-foreground">/resume</span>
						</div>
						<p className="mt-1 text-xs text-muted-foreground">
							访客打开站点 /resume
							时看到这位成员的公开主简历，只列出公开主简历正常的成员。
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
											不设置（访问 /resume 显示未公开）
										</SelectItem>
										{candidateOptions.map((opt) => (
											<SelectItem key={opt.username} value={opt.username}>
												{opt.displayName} (@{opt.username}) ·{" "}
												{opt.resumeTitle}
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
											{updateSettingsMutation.isPending ? "保存中…" : "保存"}
										</Button>
									</div>
								)}
							</div>
						)}
					</Card>

					<Card className="gap-0 rounded-2xl p-5 shadow-xs">
						<h2 className="font-semibold text-base">默认份数上限</h2>
						<p className="mt-1 text-xs text-muted-foreground">
							成员在「我的简历」里最多能建几份（1–100），已有的简历不受下调影响。
						</p>

						{settingsQuery.isLoading ? (
							<Skeleton className="mt-4 h-10 w-full" />
						) : (
							<div className="mt-4 flex flex-wrap items-center gap-3">
								<NumberInput
									aria-label="默认份数上限"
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
											{updateSettingsMutation.isPending ? "保存中…" : "保存"}
										</Button>
									</div>
								)}
							</div>
						)}
					</Card>
				</div>

				{/* 公开主简历成员表格（遵循 admin-data-table 滚动高度链） */}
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
						onRowClick={(row) => setDetailUserId(row.owner_id)}
						emptyTitle="暂无公开主简历"
						emptyDescription="目前还没有成员将简历设为公开主简历，后台不会访问成员的私有工作稿。"
						filteredTitle="没有匹配的成员或简历"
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
									<h2 className="font-semibold text-base">成员的简历</h2>
									<span className="text-xs text-muted-foreground">
										{paged?.pagination?.total ?? 0} 位成员公开中
									</span>
								</div>
								<div className="w-full sm:w-64">
									<Input
										leading={<Search className="size-4" />}
										clearable
										aria-label="搜索成员或简历标题"
										placeholder="搜索成员或简历标题…"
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
					<p className="mt-2 shrink-0 text-xs text-muted-foreground">
						后台只显示简历标题、状态和统计，不显示正文与工作稿；联系方式按成员的公开脱敏设置处理。
					</p>
				</div>
			</TabsContent>

			{/* Tab 2: 渲染服务 */}
			<TabsContent value="renderer" className="mt-0 flex-1 overflow-y-auto pb-6">
				<AdminRendererTab canManage={canManage} />
			</TabsContent>

			{/* Tab 3: 审计记录 */}
			<TabsContent value="audit" className="mt-0 flex min-h-0 flex-1 flex-col">
				<AdminAuditTab />
			</TabsContent>

			{/* 右侧成员详情抽屉 */}
			<AdminMemberDetailSheet
				userId={detailUserId}
				siteDefaultUsername={savedDefaultUsername}
				canManage={canManage}
				onClose={() => setDetailUserId(null)}
				onRequestUnpublish={(target) => openUnpublishDialog(target)}
			/>

			{/* 紧急下架原因确认框 */}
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
							{unpublishTarget && unpublishTarget.activeShareCount > 0
								? `下架后公开页立即停用并一并停用该简历名下 ${unpublishTarget.activeShareCount} 条私密链接（恢复公开不会自动恢复链接），操作人与原因会写入审计日志。`
								: "下架后公开页立即停用并清除主简历标记，操作人与原因会写入审计日志。"}
						</DialogDescription>
					</DialogHeader>

					<DialogBody className="space-y-4">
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
					</DialogBody>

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
							<ShieldAlert className="size-3.5" />
							{unpublishMutation.isPending ? "处理中…" : "确认下架"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</Tabs>
	);
}

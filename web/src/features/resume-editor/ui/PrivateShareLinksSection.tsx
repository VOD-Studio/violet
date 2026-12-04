import { buildResumeShareURL } from "@entities/resume/api/client";
import {
	useCreateMyResumeShare,
	useMyResumeShares,
	useRevokeMyResumeShare,
	useUpdateMyResumeShare,
} from "@entities/resume/api/queries";
import { createDefaultPrivacyMask, resumeErrorMessage } from "@entities/resume/model/helpers";
import type {
	ResumeDetailDTO,
	ResumePrivacyMask,
	ResumeShareLinkDTO,
} from "@entities/resume/model/types";
import { Badge, Button, ConfirmDialog, Input, Skeleton, Switch } from "@violet/ui";
import {
	Ban,
	ChevronDown,
	ChevronUp,
	Copy,
	Download,
	ExternalLink,
	Eye,
	KeyRound,
	Link2,
	Lock,
	Plus,
	SlidersHorizontal,
} from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

/** 有效期快捷预设（null 表示永不过期） */
const EXPIRY_PRESETS = [
	{ label: "永不过期", days: null },
	{ label: "7 天", days: 7 },
	{ label: "30 天", days: 30 },
	{ label: "90 天", days: 90 },
] as const;

export interface PrivateShareLinksSectionProps {
	/** 当前正在管理的简历详情（需已发布才可签发新短链） */
	resume: ResumeDetailDTO;
}

/**
 * 简历私密短链管理区：支持为不同公司/猎头签发多条独立短链，各自独立配置脱敏、访问码、有效期与 PDF 权限。
 */
export function PrivateShareLinksSection({ resume }: PrivateShareLinksSectionProps) {
	const formId = useId();
	const sharesQuery = useMyResumeShares(resume.id, Boolean(resume.id));
	const createShare = useCreateMyResumeShare(resume.id);
	const updateShare = useUpdateMyResumeShare(resume.id);
	const revokeShare = useRevokeMyResumeShare(resume.id);

	const [createOpen, setCreateOpen] = useState(false);
	const [editingId, setEditingId] = useState<string | null>(null);
	const [revokeTarget, setRevokeTarget] = useState<ResumeShareLinkDTO | null>(null);

	// 新建表单草稿状态
	const [label, setLabel] = useState("");
	const [passcode, setPasscode] = useState("");
	const [expiryDays, setExpiryDays] = useState<number | null>(30);
	const [allowPDF, setAllowPDF] = useState(true);
	const [mask, setMask] = useState<ResumePrivacyMask>(() => ({
		...createDefaultPrivacyMask(),
		// 投递给 HR 的私密短链默认放开手机和邮箱，作者可按需关闭
		hide_phone: false,
		hide_email: false,
		watermark: "",
	}));

	const baseDoc = resume.published_doc ?? resume.draft_doc;
	const visibleSections = (baseDoc.sections ?? []).filter((s) => s.visible);

	const resetCreateForm = () => {
		setLabel("");
		setPasscode("");
		setExpiryDays(30);
		setAllowPDF(true);
		setMask({
			...createDefaultPrivacyMask(),
			hide_phone: false,
			hide_email: false,
			watermark: "",
		});
	};

	const handleCreate = async () => {
		const trimmedCode = passcode.trim();
		if (trimmedCode.length > 0 && (trimmedCode.length < 4 || trimmedCode.length > 64)) {
			toast.error("访问码长度需在 4 到 64 个字符之间");
			return;
		}
		try {
			const created = await createShare.mutateAsync({
				label: label.trim(),
				passcode: trimmedCode || undefined,
				privacy_mask: mask,
				allow_pdf: allowPDF,
				expires_in_days: expiryDays,
			});
			toast.success("私密分享短链已生成");
			const shareUrl = buildResumeShareURL(created.token);
			try {
				await navigator.clipboard.writeText(shareUrl);
				toast.success("短链地址已自动复制到剪贴板");
			} catch {
				// 剪贴板不可用时静默忽略，用户可点击卡片上的复制按钮
			}
			resetCreateForm();
			setCreateOpen(false);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "创建私密短链失败"));
		}
	};

	const handleCopy = async (token: string) => {
		try {
			await navigator.clipboard.writeText(buildResumeShareURL(token));
			toast.success("私密短链已复制");
		} catch {
			toast.error("复制链接失败");
		}
	};

	const handleConfirmRevoke = async () => {
		if (!revokeTarget) return;
		try {
			await revokeShare.mutateAsync(revokeTarget.id);
			toast.success("已吊销该分享短链，访客将无法继续打开");
			if (editingId === revokeTarget.id) setEditingId(null);
			setRevokeTarget(null);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "吊销短链失败"));
		}
	};

	const shares = sharesQuery.data ?? [];
	const activeCount = shares.filter((s) => s.is_active).length;

	return (
		<section className="mt-8 border-t border-border/70 pt-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<div className="flex items-center gap-2">
						<h3 className="font-semibold text-base">私密投递短链</h3>
						{activeCount > 0 && (
							<Badge tone="accent" className="font-mono text-xs">
								{activeCount} 条生效中
							</Badge>
						)}
					</div>
					<p className="mt-0.5 text-xs text-muted-foreground">
						为不同公司或猎头签发独立短链，各自控制访问码、脱敏字段、水印与 PDF
						权限；随时可吊销
					</p>
				</div>
				<Button
					size="sm"
					variant={createOpen ? "secondary" : "primary"}
					disabled={!resume.is_published}
					onClick={() => setCreateOpen((v) => !v)}
				>
					<Plus className="size-3.5" />
					{createOpen ? "收起表单" : "新建短链"}
				</Button>
			</div>

			{!resume.is_published && (
				<p className="mt-3 rounded-lg bg-muted/50 px-3.5 py-2.5 text-xs text-muted-foreground">
					当前简历尚未发布。请先点击右上角「发布」生成发布版快照后，再签发私密短链。
				</p>
			)}

			{/* 新建私密短链表单 */}
			{createOpen && resume.is_published && (
				<div className="mt-4 space-y-4 rounded-xl bg-muted/35 p-4 ring-1 ring-border/70">
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1">
							<label
								htmlFor={`${formId}-label`}
								className="block text-xs text-muted-foreground"
							>
								投递备注（可选）
							</label>
							<Input
								id={`${formId}-label`}
								value={label}
								maxLength={120}
								placeholder="例如：某某公司 · 后端架构师面试"
								onChange={(e) => setLabel(e.target.value)}
							/>
						</div>
						<div className="space-y-1">
							<label
								htmlFor={`${formId}-passcode`}
								className="block text-xs text-muted-foreground"
							>
								访问码（可选，4–64 字符）
							</label>
							<Input
								id={`${formId}-passcode`}
								value={passcode}
								maxLength={64}
								placeholder="留空则凭短链直接查看"
								onChange={(e) => setPasscode(e.target.value)}
							/>
						</div>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<span className="block text-xs text-muted-foreground">有效期</span>
							<div className="flex flex-wrap gap-1.5">
								{EXPIRY_PRESETS.map((preset) => (
									<Button
										key={preset.label}
										type="button"
										size="sm"
										variant={
											expiryDays === preset.days ? "primary" : "secondary"
										}
										onClick={() => setExpiryDays(preset.days)}
									>
										{preset.label}
									</Button>
								))}
							</div>
						</div>
						<div className="space-y-1">
							<label
								htmlFor={`${formId}-watermark`}
								className="block text-xs text-muted-foreground"
							>
								PDF / 纸面页脚水印（可选）
							</label>
							<Input
								id={`${formId}-watermark`}
								value={mask.watermark ?? ""}
								maxLength={60}
								placeholder="例如：仅供某某公司招聘评审使用"
								onChange={(e) =>
									setMask((prev) => ({ ...prev, watermark: e.target.value }))
								}
							/>
						</div>
					</div>

					<ShareMaskControls
						mask={mask}
						allowPDF={allowPDF}
						sections={visibleSections}
						onChangeMask={setMask}
						onChangeAllowPDF={setAllowPDF}
					/>

					<div className="flex justify-end gap-2 border-t border-border/60 pt-3">
						<Button
							type="button"
							size="sm"
							variant="ghost"
							onClick={() => setCreateOpen(false)}
						>
							取消
						</Button>
						<Button
							type="button"
							size="sm"
							disabled={createShare.isPending}
							onClick={() => void handleCreate()}
						>
							<Link2 className="size-3.5" />
							{createShare.isPending ? "生成中…" : "生成并复制短链"}
						</Button>
					</div>
				</div>
			)}

			{/* 短链列表三态渲染 */}
			<div className="mt-4 space-y-3">
				{sharesQuery.isLoading ? (
					<div className="space-y-2.5">
						<Skeleton className="h-24 w-full rounded-xl" />
						<Skeleton className="h-24 w-full rounded-xl" />
					</div>
				) : sharesQuery.isError ? (
					<p className="rounded-lg bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
						{resumeErrorMessage(sharesQuery.error, "加载私密短链列表失败")}
					</p>
				) : shares.length === 0 ? (
					<div className="rounded-xl border border-dashed border-border/80 px-4 py-6 text-center text-xs text-muted-foreground">
						还没有创建私密短链。需要发给特定公司或猎头时，可点击上方「新建短链」。
					</div>
				) : (
					shares.map((item) => (
						<ShareLinkCard
							key={item.id}
							item={item}
							sections={visibleSections}
							isEditing={editingId === item.id}
							isUpdating={updateShare.isPending}
							onToggleEdit={() =>
								setEditingId((curr) => (curr === item.id ? null : item.id))
							}
							onCopy={() => void handleCopy(item.token)}
							onRevoke={() => setRevokeTarget(item)}
							onSave={async (payload) => {
								try {
									await updateShare.mutateAsync({ shareId: item.id, payload });
									toast.success("短链配置已更新");
									setEditingId(null);
								} catch (err) {
									toast.error(resumeErrorMessage(err, "更新短链失败"));
								}
							}}
						/>
					))
				)}
			</div>

			<ConfirmDialog
				open={Boolean(revokeTarget)}
				onOpenChange={(open) => {
					if (!open) setRevokeTarget(null);
				}}
				title={`吊销「${revokeTarget?.label || "未命名短链"}」？`}
				description="吊销后，持有该链接的访客将立即无法查看或下载简历，且无法恢复。"
				confirmLabel="吊销短链"
				loading={revokeShare.isPending}
				onConfirm={() => void handleConfirmRevoke()}
			/>
		</section>
	);
}

interface ShareMaskControlsProps {
	mask: ResumePrivacyMask;
	allowPDF: boolean;
	sections: Array<{ id: string; title: string }>;
	onChangeMask: (next: ResumePrivacyMask) => void;
	onChangeAllowPDF: (next: boolean) => void;
}

/** 单条短链的独立脱敏与 PDF 权限开关组（新建与编辑复用） */
function ShareMaskControls({
	mask,
	allowPDF,
	sections,
	onChangeMask,
	onChangeAllowPDF,
}: ShareMaskControlsProps) {
	const allowPdfSwitchId = useId();
	const patch = (delta: Partial<ResumePrivacyMask>) => onChangeMask({ ...mask, ...delta });
	const toggleSection = (sectionId: string, visible: boolean) => {
		const prev = mask.hidden_section_ids ?? [];
		const next = visible
			? prev.filter((id) => id !== sectionId)
			: Array.from(new Set([...prev, sectionId]));
		patch({ hidden_section_ids: next });
	};

	return (
		<div className="space-y-3 rounded-lg bg-card/80 p-3.5 ring-1 ring-border/60">
			<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
				<span className="font-medium text-xs">这条短链允许对方看到</span>
				<div className="inline-flex items-center gap-2 text-xs">
					<label
						htmlFor={allowPdfSwitchId}
						className="cursor-pointer text-muted-foreground"
					>
						允许导出 PDF
					</label>
					<Switch
						id={allowPdfSwitchId}
						checked={allowPDF}
						aria-label="允许通过该短链导出 PDF"
						onCheckedChange={onChangeAllowPDF}
					/>
				</div>
			</div>

			<div className="grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-3">
				<CompactSwitch
					label="手机号"
					checked={!mask.hide_phone}
					onChange={(v) => patch({ hide_phone: !v })}
				/>
				<CompactSwitch
					label="微信"
					checked={!mask.hide_wechat}
					onChange={(v) => patch({ hide_wechat: !v })}
				/>
				<CompactSwitch
					label="邮箱"
					checked={!mask.hide_email}
					onChange={(v) => patch({ hide_email: !v })}
				/>
				<CompactSwitch
					label="所在地"
					checked={!mask.hide_location}
					onChange={(v) => patch({ hide_location: !v })}
				/>
				<CompactSwitch
					label="头像"
					checked={!mask.hide_avatar}
					onChange={(v) => patch({ hide_avatar: !v })}
				/>
				<CompactSwitch
					label="期望薪资"
					checked={!mask.hide_salary}
					onChange={(v) => patch({ hide_salary: !v })}
				/>
				<CompactSwitch
					label="个人信息"
					checked={Boolean(mask.show_personal_info)}
					onChange={(v) => patch({ show_personal_info: v })}
				/>
				<CompactSwitch
					label="真实公司名"
					checked={!mask.alias_org}
					onChange={(v) => patch({ alias_org: !v })}
				/>
			</div>

			{sections.length > 0 && (
				<div className="border-t border-border/60 pt-2.5">
					<span className="mb-1.5 block text-xs text-muted-foreground">可见区块</span>
					<div className="flex flex-wrap gap-2">
						{sections.map((sec) => {
							const visible = !(mask.hidden_section_ids ?? []).includes(sec.id);
							return (
								<button
									key={sec.id}
									type="button"
									aria-pressed={visible}
									onClick={() => toggleSection(sec.id, !visible)}
									className={`rounded-md px-2.5 py-1 text-xs ring-1 transition-colors ${
										visible
											? "bg-primary/10 text-primary ring-primary/30"
											: "bg-muted/50 text-muted-foreground line-through ring-border/60"
									}`}
								>
									{sec.title}
								</button>
							);
						})}
					</div>
				</div>
			)}
		</div>
	);
}

function CompactSwitch({
	label,
	checked,
	onChange,
}: {
	label: string;
	checked: boolean;
	onChange: (next: boolean) => void;
}) {
	return (
		<div className="flex items-center justify-between gap-2">
			<span className={`text-xs ${checked ? "text-foreground" : "text-muted-foreground"}`}>
				{label}
			</span>
			<Switch checked={checked} aria-label={`${label}可见`} onCheckedChange={onChange} />
		</div>
	);
}

interface ShareLinkCardProps {
	item: ResumeShareLinkDTO;
	sections: Array<{ id: string; title: string }>;
	isEditing: boolean;
	isUpdating: boolean;
	onToggleEdit: () => void;
	onCopy: () => void;
	onRevoke: () => void;
	onSave: (payload: {
		label: string;
		privacy_mask: ResumePrivacyMask;
		allow_pdf: boolean;
		passcode?: string;
		clear_passcode?: boolean;
		expires_in_days?: number | null;
		clear_expiry?: boolean;
	}) => Promise<void>;
}

/** 单条私密短链卡片：展示状态、统计、复制与可展开的编辑配置区 */
function ShareLinkCard({
	item,
	sections,
	isEditing,
	isUpdating,
	onToggleEdit,
	onCopy,
	onRevoke,
	onSave,
}: ShareLinkCardProps) {
	const [editLabel, setEditLabel] = useState(item.label);
	const [editAllowPDF, setEditAllowPDF] = useState(item.allow_pdf);
	const [editMask, setEditMask] = useState<ResumePrivacyMask>(() => ({
		...createDefaultPrivacyMask(),
		...item.privacy_mask,
	}));
	const [newPasscode, setNewPasscode] = useState("");
	const [clearPasscode, setClearPasscode] = useState(false);
	// "keep" 表示保持原有效期不变；"never" 改为永不过期；数字表示从现在起续期 N 天
	const [expiryAction, setExpiryAction] = useState<"keep" | "never" | number>("keep");

	const statusBadge = item.revoked_at ? (
		<Badge tone="off">已吊销</Badge>
	) : !item.is_active ? (
		<Badge tone="warning">已过期</Badge>
	) : (
		<Badge tone="ok">生效中</Badge>
	);

	const sharePath = `/r/${item.token}`;
	const expiryText = item.expires_at ? `到期：${formatShortDate(item.expires_at)}` : "永不过期";

	const handleSubmitEdit = async () => {
		const trimmedCode = newPasscode.trim();
		if (
			!clearPasscode &&
			trimmedCode.length > 0 &&
			(trimmedCode.length < 4 || trimmedCode.length > 64)
		) {
			toast.error("访问码长度需在 4 到 64 个字符之间");
			return;
		}
		await onSave({
			label: editLabel.trim(),
			privacy_mask: editMask,
			allow_pdf: editAllowPDF,
			passcode: !clearPasscode && trimmedCode ? trimmedCode : undefined,
			clear_passcode: clearPasscode || undefined,
			expires_in_days: typeof expiryAction === "number" ? expiryAction : undefined,
			clear_expiry: expiryAction === "never" || undefined,
		});
		setNewPasscode("");
		setClearPasscode(false);
		setExpiryAction("keep");
	};

	return (
		<div
			className={`rounded-xl p-4 ring-1 transition-colors ${
				item.is_active
					? "bg-muted/25 ring-border/70"
					: "bg-muted/15 opacity-75 ring-border/50"
			}`}
		>
			<div className="flex flex-wrap items-start justify-between gap-2">
				<div className="min-w-0 flex-1 space-y-1">
					<div className="flex flex-wrap items-center gap-2">
						<span className="truncate font-medium text-sm">
							{item.label || "未命名私密短链"}
						</span>
						{statusBadge}
						{item.has_passcode && (
							<Badge tone="neutral" icon={<Lock className="size-3" />}>
								需访问码
							</Badge>
						)}
						{!item.allow_pdf && <Badge tone="off">仅在线阅读</Badge>}
					</div>
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground">
						<span className="inline-flex items-center gap-1">
							<Eye className="size-3" />
							{item.view_count} 次浏览
						</span>
						<span className="inline-flex items-center gap-1">
							<Download className="size-3" />
							{item.download_count} 次下载
						</span>
						<span>{expiryText}</span>
						{item.last_accessed_at && (
							<span>最近访问：{formatShortDate(item.last_accessed_at)}</span>
						)}
					</div>
				</div>

				<div className="flex flex-wrap items-center gap-1.5">
					{item.is_active && (
						<>
							<Button type="button" size="sm" variant="secondary" onClick={onCopy}>
								<Copy className="size-3.5" />
								复制短链
							</Button>
							<Button type="button" size="sm" variant="ghost" asChild>
								<a
									href={sharePath}
									target="_blank"
									rel="noopener noreferrer"
									aria-label="在新窗口预览私密短链"
								>
									<ExternalLink className="size-3.5" />
								</a>
							</Button>
						</>
					)}
					{!item.revoked_at && (
						<>
							<Button type="button" size="sm" variant="ghost" onClick={onToggleEdit}>
								<SlidersHorizontal className="size-3.5" />
								{isEditing ? (
									<ChevronUp className="size-3.5" />
								) : (
									<ChevronDown className="size-3.5" />
								)}
							</Button>
							<Button
								type="button"
								size="sm"
								variant="ghost"
								className="text-destructive hover:text-destructive"
								aria-label="吊销短链"
								onClick={onRevoke}
							>
								<Ban className="size-3.5" />
							</Button>
						</>
					)}
				</div>
			</div>

			{item.is_active && (
				<div className="mt-2.5 flex items-center gap-2 rounded-lg bg-card px-3 py-1.5 ring-1 ring-border/60">
					<code className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
						{buildResumeShareURL(item.token)}
					</code>
					{item.privacy_mask.watermark && (
						<span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
							水印：{item.privacy_mask.watermark}
						</span>
					)}
				</div>
			)}

			{isEditing && !item.revoked_at && (
				<div className="mt-3 space-y-3 border-t border-border/60 pt-3">
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1">
							<label
								htmlFor={`share-edit-label-${item.id}`}
								className="block text-xs text-muted-foreground"
							>
								备注标签
							</label>
							<Input
								id={`share-edit-label-${item.id}`}
								value={editLabel}
								maxLength={120}
								onChange={(e) => setEditLabel(e.target.value)}
							/>
						</div>
						<div className="space-y-1">
							<label
								htmlFor={`share-edit-watermark-${item.id}`}
								className="block text-xs text-muted-foreground"
							>
								页脚水印
							</label>
							<Input
								id={`share-edit-watermark-${item.id}`}
								value={editMask.watermark ?? ""}
								maxLength={60}
								placeholder="留空不显示水印"
								onChange={(e) =>
									setEditMask((prev) => ({ ...prev, watermark: e.target.value }))
								}
							/>
						</div>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
								<KeyRound className="size-3" />
								访问码（修改后旧访客需重新验证）
							</span>
							<div className="flex items-center gap-2">
								<Input
									value={newPasscode}
									disabled={clearPasscode}
									maxLength={64}
									placeholder={
										item.has_passcode
											? "留空保持原访问码不变"
											: "输入 4–64 位字符开启访问码"
									}
									onChange={(e) => setNewPasscode(e.target.value)}
								/>
								{item.has_passcode && (
									<Button
										type="button"
										size="sm"
										variant={clearPasscode ? "destructive" : "secondary"}
										onClick={() => setClearPasscode((v) => !v)}
									>
										{clearPasscode ? "将清除" : "清除"}
									</Button>
								)}
							</div>
						</div>

						<div className="space-y-1.5">
							<span className="block text-xs text-muted-foreground">调整有效期</span>
							<div className="flex flex-wrap gap-1.5">
								<Button
									type="button"
									size="sm"
									variant={expiryAction === "keep" ? "primary" : "secondary"}
									onClick={() => setExpiryAction("keep")}
								>
									保持不变
								</Button>
								<Button
									type="button"
									size="sm"
									variant={expiryAction === "never" ? "primary" : "secondary"}
									onClick={() => setExpiryAction("never")}
								>
									永不过期
								</Button>
								{[7, 30, 90].map((d) => (
									<Button
										key={d}
										type="button"
										size="sm"
										variant={expiryAction === d ? "primary" : "secondary"}
										onClick={() => setExpiryAction(d)}
									>
										+{d} 天
									</Button>
								))}
							</div>
						</div>
					</div>

					<ShareMaskControls
						mask={editMask}
						allowPDF={editAllowPDF}
						sections={sections}
						onChangeMask={setEditMask}
						onChangeAllowPDF={setEditAllowPDF}
					/>

					<div className="flex justify-end gap-2">
						<Button type="button" size="sm" variant="ghost" onClick={onToggleEdit}>
							取消
						</Button>
						<Button
							type="button"
							size="sm"
							disabled={isUpdating}
							onClick={() => void handleSubmitEdit()}
						>
							{isUpdating ? "保存中…" : "保存修改"}
						</Button>
					</div>
				</div>
			)}
		</div>
	);
}

function formatShortDate(iso?: string | null): string {
	if (!iso) return "—";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "—";
	return d.toLocaleDateString("zh-CN").replace(/\//g, ".");
}

import { buildResumeShareURL } from "@entities/resume/api/client";
import {
	useCreateMyResumeShare,
	useMyResumeShares,
	useRevokeMyResumeShare,
	useUpdateMyResumeShare,
} from "@entities/resume/api/queries";
import {
	collectSelectableBullets,
	createDefaultPrivacyMask,
	resumeErrorMessage,
} from "@entities/resume/model/helpers";
import type {
	ResumeDetailDTO,
	ResumeDocument,
	ResumePrivacyMask,
	ResumeShareLinkDTO,
} from "@entities/resume/model/types";
import { Button, Checkbox, ConfirmDialog, Input, Skeleton, Switch } from "@violet/ui";
import {
	ArrowLeft,
	ChevronDown,
	ChevronRight,
	Copy,
	Globe,
	KeyRound,
	Link2,
	Lock,
	Plus,
	X,
} from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";

/** 分享面板向右侧纸面同步的实时预览上下文 */
export interface SharePreviewTarget {
	/** 预览顶栏左侧主标题（如「字节跳动 · 基础架构 看到的发布版」） */
	viewerName: string;
	/** 当前正在编辑或查看的脱敏规则 */
	mask: ResumePrivacyMask;
	/** 可选页脚水印文本 */
	watermark?: string;
}

/** 编辑器内联「分享与公开」面板属性 */
export interface SharePanelProps {
	resume: ResumeDetailDTO;
	username?: string;
	enabled: boolean;
	allowPDF: boolean;
	mask: ResumePrivacyMask;
	isDirty: boolean;
	isSaving: boolean;
	onChangeEnabled: (next: boolean) => void;
	onChangeAllowPDF: (next: boolean) => void;
	onChangeMask: (next: ResumePrivacyMask) => void;
	onSave: () => Promise<void>;
	onBackToEdit: () => void;
	/** 选中的分享对象或脱敏规则变化时同步给右侧实时预览纸面 */
	onPreviewTargetChange?: (target: SharePreviewTarget) => void;
}

/** 有效期快捷预设（null 表示永不过期） */
const EXPIRY_PRESETS = [
	{ label: "永不过期", days: null },
	{ label: "7 天", days: 7 },
	{ label: "30 天", days: 30 },
	{ label: "90 天", days: 90 },
] as const;

type SelectedTarget = { kind: "public" } | { kind: "share"; shareId: string };

/**
 * 编辑器内联「分享与公开」主从联动面板（对齐 UED `ResumeEditorShare`）。
 *
 * - 上半区：公开主简历行 + 私密短链列表（点击任一行即切换下方设置区与右侧纸面预览）；
 * - 下半区：统一呈现当前选中对象的链接复制条、三列正向脱敏开关「对方能看到」与附加选项；
 * - 私密短链额外支持备注、页脚水印、访问码（重设/清除）、有效期调整与即时吊销。
 */
export function SharePanel({
	resume,
	username,
	enabled,
	allowPDF,
	mask,
	isDirty,
	isSaving,
	onChangeEnabled,
	onChangeAllowPDF,
	onChangeMask,
	onSave,
	onBackToEdit,
	onPreviewTargetChange,
}: SharePanelProps) {
	const formId = useId();
	const sharesQuery = useMyResumeShares(resume.id, Boolean(resume.id));
	const createShare = useCreateMyResumeShare(resume.id);
	const updateShare = useUpdateMyResumeShare(resume.id);
	const revokeShare = useRevokeMyResumeShare(resume.id);

	const [selected, setSelected] = useState<SelectedTarget>({ kind: "public" });
	const [createOpen, setCreateOpen] = useState(false);
	const [revokeTarget, setRevokeTarget] = useState<ResumeShareLinkDTO | null>(null);
	const [picksOpen, setPicksOpen] = useState(false);

	// 新建私密短链表单草稿
	const [newLabel, setNewLabel] = useState("");
	const [newPasscode, setNewPasscode] = useState("");
	const [newExpiryDays, setNewExpiryDays] = useState<number | null>(30);
	const [newWatermark, setNewWatermark] = useState("");
	const [newAllowPDF, setNewAllowPDF] = useState(true);

	// 选中私密短链的本地编辑态（修改即时反映在右侧纸面预览中）
	const [shareLabel, setShareLabel] = useState("");
	const [shareAllowPDF, setShareAllowPDF] = useState(true);
	const [shareMask, setShareMask] = useState<ResumePrivacyMask>(createDefaultPrivacyMask);
	const [shareNewPasscode, setShareNewPasscode] = useState("");
	const [shareClearPasscode, setShareClearPasscode] = useState(false);
	const [shareExpiryAction, setShareExpiryAction] = useState<"keep" | "never" | number>("keep");
	const [shareDirty, setShareDirty] = useState(false);

	const shares = sharesQuery.data ?? [];
	const activeShareCount = useMemo(() => shares.filter((s) => s.is_active).length, [shares]);

	const selectedShare = useMemo(() => {
		if (selected.kind !== "share") return null;
		return shares.find((s) => s.id === selected.shareId) ?? null;
	}, [selected, shares]);

	// 当选中对象切换到一条具体短链时，从服务端 DTO 载入其编辑草稿
	useEffect(() => {
		if (!selectedShare) return;
		setShareLabel(selectedShare.label);
		setShareAllowPDF(selectedShare.allow_pdf);
		setShareMask({
			...createDefaultPrivacyMask(),
			...selectedShare.privacy_mask,
		});
		setShareNewPasscode("");
		setShareClearPasscode(false);
		setShareExpiryAction("keep");
		setShareDirty(false);
		setPicksOpen(false);
	}, [selectedShare]);

	// 同步当前选中对象的脱敏规则与水印给右侧纸面实时预览
	useEffect(() => {
		if (!onPreviewTargetChange) return;
		if (selectedShare) {
			onPreviewTargetChange({
				viewerName: selectedShare.label || "未命名私密链接",
				mask: shareMask,
				watermark: shareMask.watermark,
			});
			return;
		}
		onPreviewTargetChange({
			viewerName: "公开访客",
			mask,
			watermark: undefined,
		});
	}, [selectedShare, shareMask, mask, onPreviewTargetChange]);

	const previewBaseDoc: ResumeDocument = resume.published_doc ?? resume.draft_doc;
	const sections = (previewBaseDoc.sections ?? []).filter((s) => s.visible);
	const bulletGroups = useMemo(() => collectSelectableBullets(previewBaseDoc), [previewBaseDoc]);
	const totalBullets = useMemo(
		() => bulletGroups.reduce((sum, g) => sum + g.bullets.length, 0),
		[bulletGroups],
	);

	const publicPath = username ? `/users/${username}/resume` : "/resume";
	const publicHostPath =
		typeof window !== "undefined" ? `${window.location.host}${publicPath}` : publicPath;
	const publicUrl =
		typeof window !== "undefined" ? `${window.location.origin}${publicPath}` : publicPath;

	const activeMask: ResumePrivacyMask = selectedShare
		? { ...createDefaultPrivacyMask(), ...shareMask }
		: { ...createDefaultPrivacyMask(), ...mask };
	const activeAllowPDF = selectedShare ? shareAllowPDF : allowPDF;
	const isRevokedShare = Boolean(selectedShare?.revoked_at);

	const hiddenBulletsSet = useMemo(
		() => new Set(activeMask.hidden_bullet_ids ?? []),
		[activeMask.hidden_bullet_ids],
	);
	const visibleBulletCount = Math.max(0, totalBullets - hiddenBulletsSet.size);

	const patchActiveMask = (delta: Partial<ResumePrivacyMask>) => {
		if (selectedShare) {
			if (isRevokedShare) return;
			setShareMask((prev) => ({ ...createDefaultPrivacyMask(), ...prev, ...delta }));
			setShareDirty(true);
		} else {
			onChangeMask({ ...createDefaultPrivacyMask(), ...mask, ...delta });
		}
	};

	const handleToggleAllowPDF = (next: boolean) => {
		if (selectedShare) {
			if (isRevokedShare) return;
			setShareAllowPDF(next);
			setShareDirty(true);
		} else {
			onChangeAllowPDF(next);
		}
	};

	const toggleSectionVisible = (sectionId: string, visible: boolean) => {
		const prev = activeMask.hidden_section_ids ?? [];
		const next = visible
			? prev.filter((id) => id !== sectionId)
			: Array.from(new Set([...prev, sectionId]));
		patchActiveMask({ hidden_section_ids: next });
	};

	const toggleBulletVisible = (bulletId: string, visible: boolean) => {
		const prev = activeMask.hidden_bullet_ids ?? [];
		const next = visible
			? prev.filter((id) => id !== bulletId)
			: Array.from(new Set([...prev, bulletId]));
		patchActiveMask({ hidden_bullet_ids: next });
	};

	const handleCopyText = async (text: string, label: string) => {
		try {
			await navigator.clipboard.writeText(text);
			toast.success(`${label}已复制`);
		} catch {
			toast.error("复制链接失败");
		}
	};

	const handleCreateShare = async () => {
		const trimmedCode = newPasscode.trim();
		if (trimmedCode.length > 0 && (trimmedCode.length < 4 || trimmedCode.length > 64)) {
			toast.error("访问码长度需在 4 到 64 个字符之间（推荐 6 位数字或字母）");
			return;
		}
		try {
			const created = await createShare.mutateAsync({
				label: newLabel.trim(),
				passcode: trimmedCode || undefined,
				privacy_mask: {
					...createDefaultPrivacyMask(),
					// 私密投递短链默认对面试官开放邮箱与微信，作者创建后可按需微调
					hide_phone: false,
					hide_email: false,
					watermark: newWatermark.trim(),
				},
				allow_pdf: newAllowPDF,
				expires_in_days: newExpiryDays,
			});
			setNewLabel("");
			setNewPasscode("");
			setNewExpiryDays(30);
			setNewWatermark("");
			setNewAllowPDF(true);
			setCreateOpen(false);
			setSelected({ kind: "share", shareId: created.id });
			const url = buildResumeShareURL(created.token);
			try {
				await navigator.clipboard.writeText(url);
				toast.success("私密链接已生成并复制到剪贴板");
			} catch {
				toast.success("私密链接已生成");
			}
		} catch (err) {
			toast.error(resumeErrorMessage(err, "创建私密链接失败"));
		}
	};

	const handleSaveSelectedShare = async () => {
		if (!selectedShare || isRevokedShare) return;
		const trimmedCode = shareNewPasscode.trim();
		if (
			!shareClearPasscode &&
			trimmedCode.length > 0 &&
			(trimmedCode.length < 4 || trimmedCode.length > 64)
		) {
			toast.error("访问码长度需在 4 到 64 个字符之间");
			return;
		}
		try {
			await updateShare.mutateAsync({
				shareId: selectedShare.id,
				payload: {
					label: shareLabel.trim(),
					privacy_mask: shareMask,
					allow_pdf: shareAllowPDF,
					passcode: !shareClearPasscode && trimmedCode ? trimmedCode : undefined,
					clear_passcode: shareClearPasscode || undefined,
					expires_in_days:
						typeof shareExpiryAction === "number" ? shareExpiryAction : undefined,
					clear_expiry: shareExpiryAction === "never" || undefined,
				},
			});
			setShareNewPasscode("");
			setShareClearPasscode(false);
			setShareExpiryAction("keep");
			setShareDirty(false);
			toast.success("私密链接设置已保存");
		} catch (err) {
			toast.error(resumeErrorMessage(err, "保存私密链接设置失败"));
		}
	};

	const handleConfirmRevoke = async () => {
		if (!revokeTarget) return;
		try {
			await revokeShare.mutateAsync(revokeTarget.id);
			toast.success("已吊销该私密链接，访客将无法继续打开");
			setRevokeTarget(null);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "吊销私密链接失败"));
		}
	};

	const currentShareUrl = selectedShare ? buildResumeShareURL(selectedShare.token) : publicUrl;
	const currentShareDisplayUrl = selectedShare
		? currentShareUrl.replace(/^https?:\/\//, "")
		: publicHostPath;

	return (
		<div className="mx-auto max-w-190 rounded-2xl bg-card p-6 shadow-sm ring-1 ring-border/60 sm:p-10">
			{/* 顶栏 */}
			<div className="flex items-center gap-3">
				<Button
					variant="ghost"
					size="sm"
					aria-label="返回编辑"
					className="-ml-2 size-8 p-0"
					onClick={onBackToEdit}
				>
					<ArrowLeft className="size-4" />
				</Button>
				<h2 className="font-semibold text-xl">分享与公开</h2>
				<span className="ml-auto text-xs text-muted-foreground">
					{resume.is_published ? "访客看到的都是发布版" : "尚未发布，请先发布后再公开"}
				</span>
			</div>

			{/* 1. 公开主简历行（主从列表第一项） */}
			<div className="mt-5">
				<button
					type="button"
					onClick={() => setSelected({ kind: "public" })}
					className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left transition-all ${
						selected.kind === "public"
							? "bg-card ring-1 ring-foreground/25 shadow-xs"
							: "bg-transparent hover:bg-muted/50"
					}`}
				>
					<span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
						<Globe className="size-4" />
					</span>
					<span className="min-w-0 flex-1">
						<span className="block font-medium text-sm text-foreground">
							公开主简历
						</span>
						<span className="block truncate font-mono text-xs text-muted-foreground">
							{publicHostPath}
						</span>
					</span>
					<span className="shrink-0 text-right">
						<span
							className={`block text-xs font-medium ${
								enabled ? "text-foreground" : "text-muted-foreground"
							}`}
						>
							{enabled ? "公开中" : "未公开"}
						</span>
						<span className="block text-xs text-muted-foreground">
							{allowPDF ? "可下载 PDF" : "仅在线浏览"}
						</span>
					</span>
				</button>
			</div>

			{/* 2. 私密链接列表区 */}
			<div className="mt-5">
				<div className="flex items-center justify-between gap-3 px-1">
					<span className="text-xs font-medium text-muted-foreground">
						私密链接 · {activeShareCount} 条有效
					</span>
					<Button
						type="button"
						size="sm"
						variant="secondary"
						className="h-7 rounded-full px-3 text-xs"
						disabled={!resume.is_published}
						onClick={() => setCreateOpen((v) => !v)}
					>
						<Plus className="size-3.5" />
						{createOpen ? "收起" : "新建链接"}
					</Button>
				</div>

				{/* 内联新建私密链接表单 */}
				{createOpen && resume.is_published && (
					<div className="mt-3 space-y-3 rounded-xl bg-muted/40 p-4 ring-1 ring-border/70">
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<div className="space-y-1">
								<label
									htmlFor={`${formId}-label`}
									className="block text-xs text-muted-foreground"
								>
									给谁看（备注名称）
								</label>
								<Input
									id={`${formId}-label`}
									value={newLabel}
									maxLength={120}
									placeholder="例如：字节跳动 · 基础架构"
									onChange={(e) => setNewLabel(e.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<label
									htmlFor={`${formId}-passcode`}
									className="block text-xs text-muted-foreground"
								>
									访问码（可选，推荐 6 位）
								</label>
								<Input
									id={`${formId}-passcode`}
									value={newPasscode}
									maxLength={64}
									placeholder="留空则凭链接直接查看"
									onChange={(e) => setNewPasscode(e.target.value)}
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
												newExpiryDays === preset.days
													? "primary"
													: "secondary"
											}
											onClick={() => setNewExpiryDays(preset.days)}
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
									页脚水印（可选）
								</label>
								<Input
									id={`${formId}-watermark`}
									value={newWatermark}
									maxLength={60}
									placeholder="例如：仅供本次面试评审"
									onChange={(e) => setNewWatermark(e.target.value)}
								/>
							</div>
						</div>

						<div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
							<div className="inline-flex items-center gap-2 text-xs text-muted-foreground">
								<Switch
									id={`${formId}-allow-pdf`}
									checked={newAllowPDF}
									aria-label="允许对方下载 PDF"
									onCheckedChange={setNewAllowPDF}
								/>
								<label htmlFor={`${formId}-allow-pdf`} className="cursor-pointer">
									允许下载 PDF
								</label>
							</div>
							<div className="flex gap-2">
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
									onClick={() => void handleCreateShare()}
								>
									{createShare.isPending ? "生成中…" : "生成并复制"}
								</Button>
							</div>
						</div>
					</div>
				)}

				{/* 私密短链主列表 */}
				<div className="mt-2.5 space-y-1">
					{sharesQuery.isLoading ? (
						<div className="space-y-2 py-1">
							<Skeleton className="h-14 w-full rounded-xl" />
							<Skeleton className="h-14 w-full rounded-xl" />
						</div>
					) : sharesQuery.isError ? (
						<p className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
							{resumeErrorMessage(sharesQuery.error, "加载私密链接列表失败")}
						</p>
					) : shares.length === 0 ? (
						<p className="rounded-xl border border-dashed border-border/70 px-4 py-4 text-center text-xs text-muted-foreground">
							暂无私密链接。需要针对某家公司或猎头单独脱敏并跟踪阅读时，点击右上角「新建链接」。
						</p>
					) : (
						shares.map((item) => {
							const isSelected =
								selected.kind === "share" && selected.shareId === item.id;
							const inactive = !item.is_active;
							return (
								<button
									key={item.id}
									type="button"
									onClick={() => setSelected({ kind: "share", shareId: item.id })}
									className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left transition-all ${
										isSelected
											? "bg-card ring-1 ring-foreground/25 shadow-xs"
											: "bg-transparent hover:bg-muted/50"
									} ${inactive ? "opacity-60" : ""}`}
								>
									<span
										className={`inline-flex size-9 shrink-0 items-center justify-center rounded-lg ${
											inactive
												? "bg-muted text-muted-foreground"
												: item.has_passcode
													? "bg-destructive/10 text-destructive"
													: "bg-muted text-muted-foreground"
										}`}
									>
										{inactive ? (
											<X className="size-4" />
										) : item.has_passcode ? (
											<Lock className="size-4" />
										) : (
											<Link2 className="size-4" />
										)}
									</span>

									<span className="min-w-0 flex-1">
										<span className="block truncate font-medium text-sm text-foreground">
											{item.label || "未命名私密链接"}
										</span>
										<span className="block truncate text-xs text-muted-foreground">
											{formatShareSubtitle(item)}
										</span>
									</span>

									<span className="shrink-0 text-right font-mono text-xs">
										<span className="block text-foreground tabular-nums">
											{formatShareStats(item)}
										</span>
										<span className="block text-muted-foreground">
											{item.last_accessed_at
												? formatRelativeTime(item.last_accessed_at)
												: "尚未访问"}
										</span>
									</span>
								</button>
							);
						})
					)}
				</div>
			</div>

			{/* 3. 下半区：当前选中对象的统一设置面板 */}
			<div className="mt-6 border-t border-border/70 pt-6">
				<div className="flex items-start justify-between gap-3">
					<div className="min-w-0">
						<h3 className="font-semibold text-base text-foreground">
							{selectedShare
								? `「${selectedShare.label || "未命名私密链接"}」的设置`
								: "「公开主简历」的设置"}
						</h3>
						<p className="mt-0.5 text-xs text-muted-foreground">
							{selectedShare
								? `${formatShareSubtitle(selectedShare)} · ${formatShareStats(selectedShare)}${
										selectedShare.last_accessed_at
											? ` · 最近 ${formatRelativeTime(selectedShare.last_accessed_at)}`
											: ""
									}`
								: "开启后可通过固定个人地址访问，作为你的全站公开名片"}
						</p>
					</div>

					{selectedShare ? (
						!selectedShare.revoked_at ? (
							<button
								type="button"
								onClick={() => setRevokeTarget(selectedShare)}
								className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
							>
								吊销
							</button>
						) : (
							<span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">
								已吊销
							</span>
						)
					) : (
						<div className="flex shrink-0 items-center gap-2">
							<span className="text-xs text-muted-foreground">
								{enabled ? "已公开" : "未公开"}
							</span>
							<Switch
								checked={enabled}
								disabled={!resume.is_published}
								aria-label="公开这份简历"
								onCheckedChange={onChangeEnabled}
							/>
						</div>
					)}
				</div>

				{/* 链接复制条 */}
				<div className="mt-3.5 flex items-center gap-2 rounded-xl bg-muted/55 px-3.5 py-2.5 ring-1 ring-border/50">
					<code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
						{currentShareDisplayUrl}
					</code>
					<button
						type="button"
						disabled={Boolean(selectedShare && !selectedShare.is_active)}
						onClick={() =>
							void handleCopyText(
								currentShareUrl,
								selectedShare ? "私密链接" : "公开简历链接",
							)
						}
						className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-card disabled:opacity-40"
					>
						<Copy className="size-3" />
						复制
					</button>
				</div>

				{/* 三列正向脱敏开关：「对方能看到」 */}
				<div className="mt-6">
					<div className="flex flex-wrap items-baseline gap-2.5">
						<h4 className="font-semibold text-sm text-foreground">对方能看到</h4>
						<span className="text-xs text-muted-foreground">
							关掉的内容在服务端裁掉，网页和 PDF 都拿不到
						</span>
					</div>

					<div
						className={`mt-4 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-3 ${
							isRevokedShare ? "pointer-events-none opacity-55" : ""
						}`}
					>
						<div className="space-y-1">
							<p className="pb-1 text-xs text-muted-foreground">联系方式</p>
							<VisibilityToggleRow
								label="手机号"
								visible={!activeMask.hide_phone}
								onChange={(v) => patchActiveMask({ hide_phone: !v })}
							/>
							<VisibilityToggleRow
								label="微信"
								visible={!activeMask.hide_wechat}
								onChange={(v) => patchActiveMask({ hide_wechat: !v })}
							/>
							<VisibilityToggleRow
								label="邮箱"
								visible={!activeMask.hide_email}
								onChange={(v) => patchActiveMask({ hide_email: !v })}
							/>
							<VisibilityToggleRow
								label="所在地"
								visible={!activeMask.hide_location}
								onChange={(v) => patchActiveMask({ hide_location: !v })}
							/>
							<VisibilityToggleRow
								label="头像"
								visible={!activeMask.hide_avatar}
								onChange={(v) => patchActiveMask({ hide_avatar: !v })}
							/>
						</div>

						<div className="space-y-1">
							<p className="pb-1 text-xs text-muted-foreground">求职</p>
							<VisibilityToggleRow
								label="期望薪资"
								visible={!activeMask.hide_salary}
								onChange={(v) => patchActiveMask({ hide_salary: !v })}
							/>
							<VisibilityToggleRow
								label="个人信息"
								visible={Boolean(activeMask.show_personal_info)}
								onChange={(v) => patchActiveMask({ show_personal_info: v })}
							/>
						</div>

						<div className="space-y-1">
							<p className="pb-1 text-xs text-muted-foreground">区块</p>
							{sections.length === 0 ? (
								<p className="text-xs text-muted-foreground">暂无可见区块</p>
							) : (
								sections.map((sec) => (
									<VisibilityToggleRow
										key={sec.id}
										label={sec.title}
										visible={
											!(activeMask.hidden_section_ids ?? []).includes(sec.id)
										}
										onChange={(v) => toggleSectionVisible(sec.id, v)}
									/>
								))
							)}
						</div>
					</div>
				</div>

				{/* 其他附加选项 */}
				<div
					className={`mt-5 border-t border-border/70 pt-3 ${
						isRevokedShare ? "pointer-events-none opacity-55" : ""
					}`}
				>
					<p className="pb-1 text-xs text-muted-foreground">其他</p>
					<div className="divide-y divide-border/60">
						<div className="flex items-center justify-between gap-4 py-3">
							<div>
								<p className="text-sm">显示真实公司名</p>
								<p className="text-xs text-muted-foreground">
									关闭后，填了「对外代称」的公司将展示代称并隐藏机构说明
								</p>
							</div>
							<Switch
								checked={!activeMask.alias_org}
								aria-label="显示真实公司名"
								onCheckedChange={(v) => patchActiveMask({ alias_org: !v })}
							/>
						</div>

						<div className="flex items-center justify-between gap-4 py-3">
							<div>
								<p className="text-sm">允许访客导出 / 下载 PDF</p>
								<p className="text-xs text-muted-foreground">
									下载的 PDF 同样遵循上方脱敏规则与页脚水印
								</p>
							</div>
							<Switch
								checked={activeAllowPDF}
								aria-label="允许访客导出 PDF"
								onCheckedChange={handleToggleAllowPDF}
							/>
						</div>

						{totalBullets > 0 && (
							<div className="py-3">
								<button
									type="button"
									onClick={() => setPicksOpen((v) => !v)}
									aria-expanded={picksOpen}
									className="flex w-full items-center justify-between gap-2 text-left text-sm"
								>
									<span>挑选对外显示的要点</span>
									<span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
										显示 {visibleBulletCount} / {totalBullets} 条
										{picksOpen ? (
											<ChevronDown className="size-3.5" />
										) : (
											<ChevronRight className="size-3.5" />
										)}
									</span>
								</button>

								{picksOpen && (
									<div className="mt-3 max-h-60 space-y-3 overflow-y-auto pr-1">
										{bulletGroups.map((grp) => (
											<div key={grp.groupTitle} className="space-y-1">
												<p className="text-xs text-muted-foreground">
													{grp.groupTitle}
												</p>
												{grp.bullets.map((b) => {
													const isVisible = !hiddenBulletsSet.has(b.id);
													const inputId = `share-bullet-${b.id}`;
													return (
														<label
															key={b.id}
															htmlFor={inputId}
															className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-muted/60"
														>
															<Checkbox
																id={inputId}
																checked={isVisible}
																onCheckedChange={(v) =>
																	toggleBulletVisible(
																		b.id,
																		Boolean(v),
																	)
																}
															/>
															<span
																className={
																	isVisible
																		? "text-foreground"
																		: "text-muted-foreground line-through"
																}
															>
																{b.text}
															</span>
														</label>
													);
												})}
											</div>
										))}
									</div>
								)}
							</div>
						)}

						{/* 私密短链专属配置：备注、水印、访问码、有效期 */}
						{selectedShare && !isRevokedShare && (
							<div className="space-y-3 py-3.5">
								<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
									<div className="space-y-1">
										<label
											htmlFor={`${formId}-edit-label`}
											className="block text-xs text-muted-foreground"
										>
											链接名称
										</label>
										<Input
											id={`${formId}-edit-label`}
											value={shareLabel}
											maxLength={120}
											onChange={(e) => {
												setShareLabel(e.target.value);
												setShareDirty(true);
											}}
										/>
									</div>
									<div className="space-y-1">
										<label
											htmlFor={`${formId}-edit-watermark`}
											className="block text-xs text-muted-foreground"
										>
											页脚水印
										</label>
										<Input
											id={`${formId}-edit-watermark`}
											value={activeMask.watermark ?? ""}
											maxLength={60}
											placeholder="留空不显示水印"
											onChange={(e) =>
												patchActiveMask({ watermark: e.target.value })
											}
										/>
									</div>
								</div>

								<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
									<div className="space-y-1">
										<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
											<KeyRound className="size-3" />
											访问码（重设后旧访客需重验）
										</span>
										<div className="flex items-center gap-2">
											<Input
												value={shareNewPasscode}
												disabled={shareClearPasscode}
												maxLength={64}
												placeholder={
													selectedShare.has_passcode
														? "留空保持原访问码"
														: "输入 4–64 位开启访问码"
												}
												onChange={(e) => {
													setShareNewPasscode(e.target.value);
													setShareDirty(true);
												}}
											/>
											{selectedShare.has_passcode && (
												<Button
													type="button"
													size="sm"
													variant={
														shareClearPasscode
															? "destructive"
															: "secondary"
													}
													onClick={() => {
														setShareClearPasscode((v) => !v);
														setShareDirty(true);
													}}
												>
													{shareClearPasscode ? "将移除" : "移除"}
												</Button>
											)}
										</div>
									</div>

									<div className="space-y-1">
										<span className="block text-xs text-muted-foreground">
											调整有效期
										</span>
										<div className="flex flex-wrap gap-1.5">
											<Button
												type="button"
												size="sm"
												variant={
													shareExpiryAction === "keep"
														? "primary"
														: "secondary"
												}
												onClick={() => setShareExpiryAction("keep")}
											>
												不变
											</Button>
											<Button
												type="button"
												size="sm"
												variant={
													shareExpiryAction === "never"
														? "primary"
														: "secondary"
												}
												onClick={() => {
													setShareExpiryAction("never");
													setShareDirty(true);
												}}
											>
												永不过期
											</Button>
											{[7, 30, 90].map((d) => (
												<Button
													key={d}
													type="button"
													size="sm"
													variant={
														shareExpiryAction === d
															? "primary"
															: "secondary"
													}
													onClick={() => {
														setShareExpiryAction(d);
														setShareDirty(true);
													}}
												>
													+{d} 天
												</Button>
											))}
										</div>
									</div>
								</div>
							</div>
						)}
					</div>
				</div>

				{/* 底部保存栏 */}
				<div className="mt-5 flex items-center justify-between gap-3 border-t border-border/70 pt-4">
					<span className="text-xs text-muted-foreground">
						{selectedShare
							? isRevokedShare
								? "已吊销的链接仅供留档查看，不可恢复"
								: shareDirty
									? "右侧纸面已实时反映修改，保存后对访客生效"
									: "当前私密链接配置已同步"
							: isDirty
								? "右侧纸面已实时反映修改，保存后对访客生效"
								: "当前公开配置已同步"}
					</span>
					<div className="flex gap-2">
						<Button variant="secondary" size="sm" onClick={onBackToEdit}>
							返回编辑
						</Button>
						{selectedShare ? (
							!isRevokedShare && (
								<Button
									size="sm"
									disabled={updateShare.isPending || !shareDirty}
									onClick={() => void handleSaveSelectedShare()}
								>
									{updateShare.isPending ? "保存中…" : "保存链接设置"}
								</Button>
							)
						) : (
							<Button
								size="sm"
								disabled={!resume.is_published || isSaving || !isDirty}
								onClick={onSave}
							>
								{isSaving ? "保存中…" : "保存公开设置"}
							</Button>
						)}
					</div>
				</div>
			</div>

			<ConfirmDialog
				open={Boolean(revokeTarget)}
				onOpenChange={(open) => {
					if (!open) setRevokeTarget(null);
				}}
				title={`吊销「${revokeTarget?.label || "未命名私密链接"}」？`}
				description="吊销后，持有该链接的访客将立即无法查看或下载简历，且无法恢复。"
				confirmLabel="吊销链接"
				loading={revokeShare.isPending}
				onConfirm={() => void handleConfirmRevoke()}
			/>
		</div>
	);
}

function VisibilityToggleRow({
	label,
	visible,
	onChange,
}: {
	label: string;
	visible: boolean;
	onChange: (visible: boolean) => void;
}) {
	return (
		<div className="flex min-h-8 items-center justify-between gap-2">
			<span
				className={`truncate text-xs ${visible ? "text-foreground" : "text-muted-foreground"}`}
			>
				{label}
			</span>
			<Switch checked={visible} aria-label={`${label}对方可见`} onCheckedChange={onChange} />
		</div>
	);
}

function formatMonthDay(iso?: string | null): string {
	if (!iso) return "";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

function formatShareSubtitle(item: ResumeShareLinkDTO): string {
	if (item.revoked_at) {
		return `已吊销 · ${formatMonthDay(item.revoked_at)}`;
	}
	const parts: string[] = [];
	if (item.has_passcode) parts.push("访问码");
	if (item.expires_at) {
		parts.push(item.is_active ? `${formatMonthDay(item.expires_at)}到期` : "已过期");
	} else {
		parts.push("不过期");
	}
	if (!item.allow_pdf) parts.push("不可下载");
	return parts.join(" · ");
}

function formatShareStats(item: ResumeShareLinkDTO): string {
	if (!item.allow_pdf && item.download_count === 0) {
		return `${item.view_count} 浏览`;
	}
	return `${item.view_count} 浏览 · ${item.download_count} 下载`;
}

function formatRelativeTime(iso: string): string {
	const t = new Date(iso).getTime();
	if (Number.isNaN(t)) return "";
	const diffMs = Date.now() - t;
	const mins = Math.floor(diffMs / 60_000);
	if (mins < 1) return "刚刚";
	if (mins < 60) return `${mins} 分钟前`;
	const hours = Math.floor(mins / 60);
	if (hours < 24) return `${hours} 小时前`;
	const days = Math.floor(hours / 24);
	if (days === 1) return "昨天";
	if (days < 30) return `${days} 天前`;
	const d = new Date(t);
	return `${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

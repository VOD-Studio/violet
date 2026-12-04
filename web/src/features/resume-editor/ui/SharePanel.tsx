import { collectSelectableBullets, createDefaultPrivacyMask } from "@entities/resume/model/helpers";
import type {
	ResumeDetailDTO,
	ResumeDocument,
	ResumePrivacyMask,
} from "@entities/resume/model/types";
import { Button, Checkbox, Switch } from "@violet/ui";
import { ArrowLeft, ChevronDown, ChevronRight, Globe, Link2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PrivateShareLinksSection } from "./PrivateShareLinksSection";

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
}

/**
 * 编辑器内联「分享与公开」面板（对齐 UED `ResumeEditorShare`）。
 *
 * 采用「对方能看到」正向分组开关，右侧纸面实时切换为访客视角的发布版脱敏预览。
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
}: SharePanelProps) {
	const [picksOpen, setPicksOpen] = useState(false);

	const previewBaseDoc: ResumeDocument = resume.published_doc ?? resume.draft_doc;
	const sections = (previewBaseDoc.sections ?? []).filter((s) => s.visible);
	const bulletGroups = useMemo(() => collectSelectableBullets(previewBaseDoc), [previewBaseDoc]);
	const totalBullets = useMemo(
		() => bulletGroups.reduce((sum, g) => sum + g.bullets.length, 0),
		[bulletGroups],
	);
	const hiddenBulletsSet = useMemo(
		() => new Set(mask.hidden_bullet_ids ?? []),
		[mask.hidden_bullet_ids],
	);
	const visibleBulletCount = Math.max(0, totalBullets - hiddenBulletsSet.size);

	const publicPath = username ? `/users/${username}/resume` : "/resume";
	const publicUrl =
		typeof window !== "undefined" ? `${window.location.origin}${publicPath}` : publicPath;

	const normalizedMask: ResumePrivacyMask = {
		...createDefaultPrivacyMask(),
		...mask,
	};

	const patchMask = (patch: Partial<ResumePrivacyMask>) => {
		onChangeMask({
			...normalizedMask,
			...patch,
		});
	};

	const toggleSectionVisible = (sectionId: string, visible: boolean) => {
		const prev = normalizedMask.hidden_section_ids ?? [];
		const next = visible
			? prev.filter((id) => id !== sectionId)
			: Array.from(new Set([...prev, sectionId]));
		patchMask({ hidden_section_ids: next });
	};

	const toggleBulletVisible = (bulletId: string, visible: boolean) => {
		const prev = normalizedMask.hidden_bullet_ids ?? [];
		const next = visible
			? prev.filter((id) => id !== bulletId)
			: Array.from(new Set([...prev, bulletId]));
		patchMask({ hidden_bullet_ids: next });
	};

	const handleCopyPublicUrl = async () => {
		try {
			await navigator.clipboard.writeText(publicUrl);
			toast.success("公开简历链接已复制");
		} catch {
			toast.error("复制链接失败");
		}
	};

	return (
		<div className="mx-auto max-w-190 rounded-2xl bg-card p-7 shadow-sm ring-1 ring-border/60 sm:p-11">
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

			{/* 公开主简历卡片 */}
			<div className="mt-5 rounded-xl bg-muted/40 p-4 ring-1 ring-border/60">
				<div className="flex items-center gap-3">
					<span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
						<Globe className="size-4" />
					</span>
					<div className="min-w-0 flex-1">
						<p className="font-semibold text-sm">公开主简历</p>
						<p className="truncate font-mono text-xs text-muted-foreground">
							{publicPath}
						</p>
					</div>
					<div className="flex items-center gap-2">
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
				</div>

				{enabled && (
					<div className="mt-3 flex items-center gap-2 rounded-lg bg-card px-3 py-1.5 ring-1 ring-border/60">
						<code className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
							{publicUrl}
						</code>
						<Button size="sm" variant="ghost" onClick={handleCopyPublicUrl}>
							<Link2 className="size-3.5" />
							复制
						</Button>
					</div>
				)}
			</div>

			{/* 分组正向开关：对方能看到 */}
			<div className="mt-6 border-t border-border/70 pt-5">
				<div className="flex items-baseline gap-2.5">
					<h3 className="font-semibold text-sm">对方能看到</h3>
					<span className="text-xs text-muted-foreground">
						关掉的内容由服务端直接裁剪，不会下发到网页与 PDF
					</span>
				</div>

				<div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-3">
					{/* 联系方式 */}
					<div className="space-y-1">
						<p className="pb-1 text-xs text-muted-foreground">联系方式</p>
						<VisibilityToggleRow
							label="手机号"
							visible={!normalizedMask.hide_phone}
							onChange={(v) => patchMask({ hide_phone: !v })}
						/>
						<VisibilityToggleRow
							label="微信"
							visible={!normalizedMask.hide_wechat}
							onChange={(v) => patchMask({ hide_wechat: !v })}
						/>
						<VisibilityToggleRow
							label="邮箱"
							visible={!normalizedMask.hide_email}
							onChange={(v) => patchMask({ hide_email: !v })}
						/>
						<VisibilityToggleRow
							label="所在地"
							visible={!normalizedMask.hide_location}
							onChange={(v) => patchMask({ hide_location: !v })}
						/>
						<VisibilityToggleRow
							label="头像"
							visible={!normalizedMask.hide_avatar}
							onChange={(v) => patchMask({ hide_avatar: !v })}
						/>
					</div>

					{/* 求职与个人 */}
					<div className="space-y-1">
						<p className="pb-1 text-xs text-muted-foreground">求职与个人</p>
						<VisibilityToggleRow
							label="期望薪资"
							visible={!normalizedMask.hide_salary}
							onChange={(v) => patchMask({ hide_salary: !v })}
						/>
						<VisibilityToggleRow
							label="个人信息"
							visible={Boolean(normalizedMask.show_personal_info)}
							onChange={(v) => patchMask({ show_personal_info: v })}
						/>
					</div>

					{/* 区块 */}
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
										!(normalizedMask.hidden_section_ids ?? []).includes(sec.id)
									}
									onChange={(v) => toggleSectionVisible(sec.id, v)}
								/>
							))
						)}
					</div>
				</div>
			</div>

			{/* 细线分隔的附加选项 */}
			<div className="mt-5 divide-y divide-border/70 border-t border-border/70">
				<div className="flex items-center justify-between gap-4 py-3">
					<div>
						<p className="text-sm">显示真实公司名</p>
						<p className="text-xs text-muted-foreground">
							关闭后，填了「对外代称」的公司将展示代称并隐藏机构说明
						</p>
					</div>
					<Switch
						checked={!normalizedMask.alias_org}
						aria-label="显示真实公司名"
						onCheckedChange={(v) => patchMask({ alias_org: !v })}
					/>
				</div>

				<div className="flex items-center justify-between gap-4 py-3">
					<div>
						<p className="text-sm">允许访客导出 / 打印 PDF</p>
						<p className="text-xs text-muted-foreground">
							导出版本同样遵循上方隐私裁剪规则
						</p>
					</div>
					<Switch
						checked={allowPDF}
						aria-label="允许访客导出 PDF"
						onCheckedChange={onChangeAllowPDF}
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
							<div className="mt-3 max-h-64 space-y-3 overflow-y-auto pr-1">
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
															toggleBulletVisible(b.id, Boolean(v))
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
			</div>

			{/* 底部保存 */}
			<div className="mt-6 flex items-center justify-between gap-3 border-t border-border/70 pt-4">
				<span className="text-xs text-muted-foreground">
					{isDirty ? "右侧预览已实时反映修改，保存后对访客生效" : "当前公开配置已同步"}
				</span>
				<div className="flex gap-2">
					<Button variant="secondary" size="sm" onClick={onBackToEdit}>
						返回编辑
					</Button>
					<Button
						size="sm"
						disabled={!resume.is_published || isSaving || !isDirty}
						onClick={onSave}
					>
						{isSaving ? "保存中…" : "保存公开设置"}
					</Button>
				</div>
			</div>

			{/* 私密投递短链管理区 */}
			<PrivateShareLinksSection resume={resume} />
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

import { useSetPrimaryMyResume } from "@entities/resume/api/queries";
import { resumeErrorMessage } from "@entities/resume/model/helpers";
import type { ResumeDetailDTO, ResumePrivacyMask } from "@entities/resume/model/types";
import {
	Button,
	Checkbox,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Switch,
} from "@violet/ui";
import { useEffect, useState } from "react";
import { toast } from "sonner";

export interface PrimarySettingsDialogProps {
	resume: ResumeDetailDTO;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/**
 * 公开主简历与服务端脱敏配置弹窗。
 *
 * 所有脱敏裁剪均在服务端完成，勾选隐藏的字段不会下发到公开接口响应。
 */
export function PrimarySettingsDialog({ resume, open, onOpenChange }: PrimarySettingsDialogProps) {
	const setPrimaryMutation = useSetPrimaryMyResume();
	const [enabled, setEnabled] = useState(resume.is_primary_public);
	const [allowPDF, setAllowPDF] = useState(resume.public_allow_pdf);
	const [mask, setMask] = useState<ResumePrivacyMask>(resume.public_privacy_mask);

	useEffect(() => {
		if (open) {
			setEnabled(resume.is_primary_public);
			setAllowPDF(resume.public_allow_pdf);
			setMask({
				hide_phone: resume.public_privacy_mask.hide_phone,
				hide_email: resume.public_privacy_mask.hide_email,
				hide_location: resume.public_privacy_mask.hide_location,
				hide_avatar: resume.public_privacy_mask.hide_avatar,
				hidden_section_ids: resume.public_privacy_mask.hidden_section_ids ?? [],
			});
		}
	}, [open, resume]);

	const toggleHiddenSection = (sectionId: string) => {
		setMask((prev) => {
			const exists = prev.hidden_section_ids.includes(sectionId);
			return {
				...prev,
				hidden_section_ids: exists
					? prev.hidden_section_ids.filter((id) => id !== sectionId)
					: [...prev.hidden_section_ids, sectionId],
			};
		});
	};

	const handleSubmit = async () => {
		try {
			await setPrimaryMutation.mutateAsync({
				id: resume.id,
				payload: {
					expected_version: resume.version,
					enabled,
					public_privacy_mask: mask,
					public_allow_pdf: allowPDF,
				},
			});
			toast.success(enabled ? "已更新公开主简历与脱敏策略" : "已取消公开主简历");
			onOpenChange(false);
		} catch (err) {
			toast.error(resumeErrorMessage(err, "更新公开设置失败"));
		}
	};

	const sections = resume.draft_doc.sections ?? [];

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent size="md">
				<DialogHeader>
					<DialogTitle>公开主简历与隐私脱敏</DialogTitle>
					<DialogDescription>
						每人至多选定一份已发布简历对外展示于个人主页，脱敏字段由服务端直接裁剪。
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-5 py-2">
					<div className="flex items-center justify-between gap-4 rounded-lg border p-3.5">
						<div className="space-y-0.5">
							<p className="text-sm font-medium">设为本人公开主简历</p>
							<p className="text-xs text-muted-foreground">
								{resume.is_published
									? "开启后将自动替换原有的公开主简历"
									: "请先完成首次发布后才能设为公开主简历"}
							</p>
						</div>
						<Switch
							checked={enabled}
							disabled={!resume.is_published}
							onCheckedChange={setEnabled}
						/>
					</div>

					<div className="flex items-center justify-between gap-4 rounded-lg border p-3.5">
						<div className="space-y-0.5">
							<p className="text-sm font-medium">允许公开页导出 PDF</p>
							<p className="text-xs text-muted-foreground">
								访客下载的 PDF 将同样应用以下隐私脱敏规则
							</p>
						</div>
						<Switch checked={allowPDF} onCheckedChange={setAllowPDF} />
					</div>

					<div className="space-y-2.5">
						<p className="text-sm font-medium">服务端脱敏裁剪字段</p>
						<div className="grid grid-cols-2 gap-2.5">
							<label
								htmlFor="mask-hide-phone"
								className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm"
							>
								<Checkbox
									id="mask-hide-phone"
									checked={mask.hide_phone}
									onCheckedChange={(v) =>
										setMask((p) => ({ ...p, hide_phone: Boolean(v) }))
									}
								/>
								<span>隐藏手机号（推荐）</span>
							</label>
							<label
								htmlFor="mask-hide-email"
								className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm"
							>
								<Checkbox
									id="mask-hide-email"
									checked={mask.hide_email}
									onCheckedChange={(v) =>
										setMask((p) => ({ ...p, hide_email: Boolean(v) }))
									}
								/>
								<span>隐藏邮箱</span>
							</label>
							<label
								htmlFor="mask-hide-location"
								className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm"
							>
								<Checkbox
									id="mask-hide-location"
									checked={mask.hide_location}
									onCheckedChange={(v) =>
										setMask((p) => ({ ...p, hide_location: Boolean(v) }))
									}
								/>
								<span>隐藏所在地</span>
							</label>
							<label
								htmlFor="mask-hide-avatar"
								className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm"
							>
								<Checkbox
									id="mask-hide-avatar"
									checked={mask.hide_avatar}
									onCheckedChange={(v) =>
										setMask((p) => ({ ...p, hide_avatar: Boolean(v) }))
									}
								/>
								<span>隐藏头像</span>
							</label>
						</div>
					</div>

					{sections.length > 0 && (
						<div className="space-y-2">
							<p className="text-sm font-medium">公开页额外隐藏区块</p>
							<div className="flex flex-wrap gap-2">
								{sections.map((sec) => {
									const checked = mask.hidden_section_ids.includes(sec.id);
									const secInputId = `mask-sec-${sec.id}`;
									return (
										<label
											key={sec.id}
											htmlFor={secInputId}
											className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs"
										>
											<Checkbox
												id={secInputId}
												checked={checked}
												onCheckedChange={() => toggleHiddenSection(sec.id)}
											/>
											<span>{sec.title}</span>
										</label>
									);
								})}
							</div>
						</div>
					)}
				</div>

				<DialogFooter>
					<Button variant="secondary" onClick={() => onOpenChange(false)}>
						取消
					</Button>
					<Button disabled={setPrimaryMutation.isPending} onClick={handleSubmit}>
						{setPrimaryMutation.isPending ? "保存中..." : "保存公开设置"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

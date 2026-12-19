import type { EmojiGroup } from "@entities/emoji/model/types";
import { useCreateEmojiGroup, useUpdateEmojiGroup } from "@features/admin-emojis/api/mutations";
import { type EmojiGroupForm, emojiGroupSchema } from "@features/admin-emojis/model/schema";
import { zodResolver } from "@hookform/resolvers/zod";
import {
	Button,
	Input,
	Label,
	Modal,
	NumberInput,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Switch,
} from "@violet/ui";

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

interface EmojiGroupFormDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	editingGroup: EmojiGroup | null;
	groupCount: number;
}

/**
 * EmojiGroupFormDialog - 创建/编辑表情分组
 *
 * 使用 React Hook Form + Zod 进行表单验证。
 * 打开时按 editingGroup 初始化表单，null 为创建态。
 */
export function EmojiGroupFormDialog({
	open,
	onOpenChange,
	editingGroup,
	groupCount,
}: EmojiGroupFormDialogProps) {
	const createGroup = useCreateEmojiGroup();
	const updateGroup = useUpdateEmojiGroup();

	const {
		register,
		handleSubmit,
		control,
		watch,
		reset,
		setValue,
		formState: { errors },
	} = useForm<EmojiGroupForm>({
		resolver: zodResolver(emojiGroupSchema),
		defaultValues: {
			name: "",
			source: "custom",
			cover_url: "",
			sort_order: 0,
			is_enabled: true,
			type: 2,
			metaSize: 1,
			metaCombinable: false,
		},
	});

	const isEnabled = watch("is_enabled");
	const groupType = watch("type");
	const metaCombinable = watch("metaCombinable");

	useEffect(() => {
		if (!open) return;
		if (editingGroup) {
			reset({
				name: editingGroup.name,
				source: editingGroup.source,
				cover_url: editingGroup.cover_url ?? "",
				sort_order: editingGroup.sort_order,
				is_enabled: editingGroup.is_enabled,
				type: editingGroup.type,
				metaSize: editingGroup.meta?.size ?? 1,
				metaCombinable: Boolean(editingGroup.meta?.combinable),
			});
		} else {
			reset({
				name: "",
				source: "custom",
				cover_url: "",
				sort_order: groupCount,
				is_enabled: true,
				type: 2,
				metaSize: 1,
				metaCombinable: false,
			});
		}
	}, [open, editingGroup, groupCount, reset]);

	const onSubmit = (data: EmojiGroupForm) => {
		const body = {
			name: data.name.trim(),
			source: data.source,
			cover_url: data.cover_url?.trim() || undefined,
			sort_order: data.sort_order,
			is_enabled: data.is_enabled,
			type: data.type,
			meta: {
				// 编辑时大小只在表情包详情里改（会同步到组内每个表情）；这里不带尺寸，
				// 免得表单拿着改尺寸前的旧值写回，服务端也沿用分组当前档位。
				size: editingGroup ? undefined : data.metaSize,
				type: editingGroup?.meta?.type || undefined,
				combinable: data.type === 2 && data.metaCombinable ? true : undefined,
			},
		};

		if (editingGroup) {
			updateGroup.mutate(
				{ id: editingGroup.id, name: editingGroup.name, body },
				{
					onSuccess: () => {
						toast.success("分组已更新");
						onOpenChange(false);
					},
					onError: (err) => toast.error(err.message),
				},
			);
		} else {
			createGroup.mutate(body, {
				onSuccess: () => {
					toast.success("分组已创建");
					onOpenChange(false);
				},
				onError: (err) => toast.error(err.message),
			});
		}
	};

	const submitting = createGroup.isPending || updateGroup.isPending;

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			title={editingGroup ? "编辑表情分组" : "创建表情分组"}
			size="md"
			footer={
				<>
					<Button
						type="button"
						variant="outline"
						onClick={() => onOpenChange(false)}
						className="w-full sm:w-auto"
						disabled={submitting}
					>
						取消
					</Button>
					<Button
						type="submit"
						form="group-form"
						loading={submitting}
						className="w-full sm:w-auto"
					>
						{editingGroup ? "更新" : "创建"}
					</Button>
				</>
			}
		>
			<form id="group-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
				<div className="space-y-2">
					<Label htmlFor="group-name">
						名称 <span className="text-destructive">*</span>
					</Label>
					<Input
						id="group-name"
						placeholder="如：经典表情"
						disabled={submitting}
						aria-invalid={!!errors.name}
						{...register("name")}
					/>
					{errors.name && (
						<p className="text-sm text-destructive">{errors.name.message}</p>
					)}
				</div>

				<div className="space-y-2">
					<Label htmlFor="group-source">来源</Label>
					<Controller
						control={control}
						name="source"
						render={({ field }) => (
							<Select value={field.value} onValueChange={field.onChange}>
								<SelectTrigger
									id="group-source"
									className="w-full"
									onPointerDown={(e) => e.stopPropagation()}
								>
									<SelectValue placeholder="选择来源" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="system">系统</SelectItem>
									<SelectItem value="bilibili">B站</SelectItem>
									<SelectItem value="custom">自定义</SelectItem>
								</SelectContent>
							</Select>
						)}
					/>
				</div>

				<div className="grid grid-cols-2 gap-3">
					<div className="space-y-2">
						<Label htmlFor="group-type">分组类型</Label>
						<Controller
							control={control}
							name="type"
							render={({ field }) => (
								<Select
									value={String(field.value)}
									onValueChange={(v) => field.onChange(Number(v))}
								>
									<SelectTrigger
										id="group-type"
										className="w-full"
										onPointerDown={(e) => e.stopPropagation()}
									>
										<SelectValue placeholder="选择类型" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="2">图片（2）</SelectItem>
										<SelectItem value="1">文字（1）</SelectItem>
									</SelectContent>
								</Select>
							)}
						/>
					</div>

					{editingGroup ? (
						<div className="space-y-2">
							<p className="text-sm font-medium">表情大小</p>
							<p className="text-muted-foreground text-xs">
								在表情包详情里调整，会同时改到组内每个表情。
							</p>
						</div>
					) : (
						<div className="space-y-2">
							<Label htmlFor="group-size">表情大小</Label>
							<Controller
								control={control}
								name="metaSize"
								render={({ field }) => (
									<Select
										value={String(field.value)}
										onValueChange={(v) => field.onChange(Number(v))}
									>
										<SelectTrigger
											id="group-size"
											className="w-full"
											onPointerDown={(e) => e.stopPropagation()}
										>
											<SelectValue placeholder="选择大小" />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="1">小（1）</SelectItem>
											<SelectItem value="2">大（2）</SelectItem>
										</SelectContent>
									</Select>
								)}
							/>
						</div>
					)}
				</div>

				<div className="space-y-2">
					<Label htmlFor="group-cover">封面图 URL</Label>
					<Input
						id="group-cover"
						placeholder="如：https://example.com/cover.png"
						disabled={submitting}
						{...register("cover_url")}
					/>
				</div>

				<div className="space-y-2">
					<Label htmlFor="group-sort">排序权重</Label>
					<NumberInput
						id="group-sort"
						min={0}
						placeholder="数字越小越靠前"
						disabled={submitting}
						{...register("sort_order", { valueAsNumber: true })}
					/>
					{errors.sort_order && (
						<p className="text-sm text-destructive">{errors.sort_order.message}</p>
					)}
				</div>

				{groupType === 2 && (
					<div className="flex items-center justify-between gap-4">
						<div className="space-y-0.5">
							<Label htmlFor="group-combinable" className="cursor-pointer">
								可拼接行内模式
							</Label>
							<p className="text-xs text-muted-foreground">
								开启后点击组内表情插入输入框无缝拼接，不作为单图贴纸即点即发
							</p>
						</div>
						<Switch
							id="group-combinable"
							checked={metaCombinable}
							disabled={submitting}
							onCheckedChange={(checked) => setValue("metaCombinable", checked)}
						/>
					</div>
				)}

				<div className="flex items-center justify-between">
					<Label htmlFor="group-enabled" className="cursor-pointer">
						启用状态
					</Label>
					<Switch
						id="group-enabled"
						checked={isEnabled}
						disabled={submitting}
						onCheckedChange={(checked) => setValue("is_enabled", checked)}
					/>
				</div>
			</form>
		</Modal>
	);
}

import type { Tag } from "@entities/tag/model/types";
import { type TagForm, tagSchema } from "@features/admin-tags/model/schema";
import { useCreateTag, useUpdateTag } from "@features/tags/api/mutations";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Input, Label, Modal } from "@violet/ui";

import { useEffect } from "react";
import { useForm } from "react-hook-form";

interface TagDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	editing?: Tag | null;
}

export function TagDialog({ open, onOpenChange, editing }: TagDialogProps) {
	const isEdit = !!editing;
	const createTag = useCreateTag();
	const updateTag = useUpdateTag();
	const {
		register,
		handleSubmit,
		reset,
		formState: { errors },
	} = useForm<TagForm>({
		resolver: zodResolver(tagSchema),
		defaultValues: { name: "" },
	});

	useEffect(() => {
		if (open) {
			reset({ name: editing?.name || "" });
		}
	}, [open, editing, reset]);

	const onSubmit = (data: TagForm) => {
		if (isEdit && editing?.id) {
			updateTag.mutate(
				{ id: editing.id, body: { name: data.name } },
				{ onSuccess: () => onOpenChange(false) },
			);
		} else {
			createTag.mutate({ name: data.name }, { onSuccess: () => onOpenChange(false) });
		}
	};

	const pending = createTag.isPending || updateTag.isPending;

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			title={isEdit ? "标签改名" : "新建标签"}
			description={
				isEdit
					? "slug 按新名称重算，已关联的文章与手记保持不变，同名话题推文不会改写"
					: "新建一个标签"
			}
			size="sm"
			footer={
				<>
					<Button
						type="button"
						variant="outline"
						onClick={() => onOpenChange(false)}
						disabled={pending}
					>
						取消
					</Button>
					<Button type="submit" form="tag-form" loading={pending}>
						{isEdit ? "保存" : "创建"}
					</Button>
				</>
			}
		>
			<form id="tag-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
				<div className="space-y-2">
					<Label htmlFor="tag-name">
						标签名 <span className="text-destructive">*</span>
					</Label>
					<Input id="tag-name" disabled={pending} {...register("name")} />
					{errors.name && (
						<p className="text-destructive text-sm">{errors.name.message}</p>
					)}
				</div>
			</form>
		</Modal>
	);
}

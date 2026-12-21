import { type EmojiTextForm, emojiTextSchema } from "@features/admin-emojis/model/schema";
import type { CreateEmojiRequest } from "@features/admin-emojis/model/types";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Input, iconProps } from "@violet/ui";
import { Check, X } from "lucide-react";
import { useEffect } from "react";
import { useForm } from "react-hook-form";

interface EmojiTextCreateBarProps {
	open: boolean;
	onClose: () => void;
	onSubmitEmoji: (body: CreateEmojiRequest) => void;
	isPending?: boolean;
}

/**
 * EmojiToolbar - 内联添加文本表情表单条（仅展开时显示，与顶部搜索解耦避免双搜索框）。
 */
export function EmojiToolbar({
	open,
	onClose,
	onSubmitEmoji,
	isPending = false,
}: EmojiTextCreateBarProps) {
	const {
		register,
		handleSubmit,
		reset,
		formState: { errors },
	} = useForm<EmojiTextForm>({
		resolver: zodResolver(emojiTextSchema),
		defaultValues: { name: "", textContent: "" },
	});

	useEffect(() => {
		if (!open) {
			reset({ name: "", textContent: "" });
		}
	}, [open, reset]);

	if (!open) return null;

	const onSubmit = (data: EmojiTextForm) => {
		onSubmitEmoji({
			name: data.name.trim(),
			text_content: data.textContent.trim(),
		});
	};

	return (
		<form
			onSubmit={handleSubmit(onSubmit)}
			className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/35 p-3"
		>
			<Input
				controlSize="sm"
				aria-label="表情名称"
				placeholder="名称"
				disabled={isPending}
				aria-invalid={!!errors.name}
				classNames={{ control: "w-36" }}
				{...register("name")}
			/>
			<Input
				controlSize="sm"
				aria-label="表情文本内容"
				placeholder="文本内容，如 (・∀・)"
				disabled={isPending}
				aria-invalid={!!errors.textContent}
				classNames={{ control: "min-w-44 flex-1" }}
				{...register("textContent")}
			/>
			<Button
				size="sm"
				type="submit"
				loading={isPending}
				leftIcon={<Check {...iconProps(14)} />}
			>
				添加
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="sm"
				iconOnly
				onClick={onClose}
				aria-label="取消添加文本"
			>
				<X {...iconProps(14)} />
			</Button>
		</form>
	);
}

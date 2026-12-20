import { useBots } from "@features/admin-bots/api/queries";
import type { ChatChannel } from "@features/chat/model/types";
import { Button, Checkbox, Field, Input, Label, Modal, Textarea } from "@violet/ui";
import { type FormEvent, useEffect, useState } from "react";
import { useSaveAdminChannel } from "../api/channels";

interface ChannelDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 为空时新建频道。 */
	channel: ChatChannel | null;
}

/** 新建或编辑频道：名称、简介与在场的 Bot。 */
export function ChannelDialog({ open, onOpenChange, channel }: ChannelDialogProps) {
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [botIDs, setBotIDs] = useState<Set<string>>(new Set());
	const bots = useBots({ page: 1, limit: 100 });
	const save = useSaveAdminChannel();

	useEffect(() => {
		if (!open) return;
		setTitle(channel?.title ?? "");
		setDescription(channel?.description ?? "");
		setBotIDs(new Set((channel?.bots ?? []).map((bot) => bot.id)));
	}, [open, channel]);

	const titleError = title.trim().length > 80 ? "名称最多 80 字" : "";
	const descriptionError = description.trim().length > 200 ? "简介最多 200 字" : "";

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		if (!title.trim() || titleError || descriptionError) return;
		save.mutate(
			{
				id: channel?.id,
				body: {
					title: title.trim(),
					description: description.trim(),
					bot_ids: [...botIDs],
				},
			},
			{ onSuccess: () => onOpenChange(false) },
		);
	};

	const toggleBot = (id: string, checked: boolean) =>
		setBotIDs((current) => {
			const next = new Set(current);
			if (checked) next.add(id);
			else next.delete(id);
			return next;
		});

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			title={channel ? "编辑频道" : "新建频道"}
			description="频道对所有登录用户公开，无需邀请即可加入。"
			footer={
				<>
					<Button
						variant="outline"
						onClick={() => onOpenChange(false)}
						disabled={save.isPending}
					>
						取消
					</Button>
					<Button
						type="submit"
						form="admin-channel-form"
						loading={save.isPending}
						disabled={!title.trim()}
					>
						{channel ? "保存" : "创建"}
					</Button>
				</>
			}
		>
			<form id="admin-channel-form" onSubmit={onSubmit} className="space-y-4">
				<Field label="名称" error={titleError}>
					<Input
						value={title}
						placeholder="如：大厅"
						onChange={(e) => setTitle(e.target.value)}
					/>
				</Field>
				<Field label="简介" optional error={descriptionError}>
					<Textarea
						rows={2}
						value={description}
						placeholder="一句话说明这个频道聊什么"
						onChange={(e) => setDescription(e.target.value)}
					/>
				</Field>
				<fieldset className="space-y-2">
					<legend className="text-sm font-medium">在场的 Bot</legend>
					{bots.isLoading ? (
						<p className="text-sm text-muted-foreground">正在加载 Bot…</p>
					) : (bots.data?.data ?? []).length === 0 ? (
						<p className="text-sm text-muted-foreground">还没有注册 Bot。</p>
					) : (
						(bots.data?.data ?? []).map((bot) => {
							const id = `channel-bot-${bot.id}`;
							return (
								<div key={bot.id} className="flex items-center gap-2">
									<Checkbox
										id={id}
										checked={botIDs.has(bot.id)}
										onCheckedChange={(checked) =>
											toggleBot(bot.id, checked === true)
										}
									/>
									<Label htmlFor={id}>
										{bot.name}
										{!bot.enabled && (
											<span className="ms-1.5 text-muted-foreground">
												（已停用）
											</span>
										)}
									</Label>
								</div>
							);
						})
					)}
				</fieldset>
			</form>
		</Modal>
	);
}

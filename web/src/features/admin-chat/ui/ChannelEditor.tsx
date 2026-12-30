import type { ChatChannel } from "@features/chat/model/types";
import { PickMark } from "@features/chat/ui/gather/PersonRow";
import { Avatar } from "@violet/ui";
import { Bot, Hash } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { useArchiveAdminChannel, useChannelBots, useSaveAdminChannel } from "../api/channels";
import { AdminField } from "./AdminField";
import { EditorColumns, EditorFoot } from "./EditableRow";

const TITLE_MAX = 80;
const DESCRIPTION_MAX = 200;

export interface ChannelEditorProps {
	/** 省略时是新建。 */
	channel?: ChatChannel;
	onClose: () => void;
}

/** 就地编辑频道：名称、简介和在场的灵伴，右边跟着显示聊天里的样子。 */
export function ChannelEditor({ channel, onClose }: ChannelEditorProps) {
	const [title, setTitle] = useState(channel?.title ?? "");
	const [description, setDescription] = useState(channel?.description ?? "");
	const [botIDs, setBotIDs] = useState<ReadonlySet<string>>(
		() => new Set(channel?.bots?.map(({ id }) => id)),
	);
	const [errors, setErrors] = useState<{ title?: string; description?: string }>({});
	const bots = useChannelBots();
	const save = useSaveAdminChannel();
	const archive = useArchiveAdminChannel();
	const active = bots.data ?? [];
	// 停用的灵伴不在可选列表里，仍要能从频道移出
	const stopped = (channel?.bots ?? []).filter(({ id }) => !active.some((bot) => bot.id === id));

	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (save.isPending) return;
		const name = title.trim();
		const about = description.trim();
		const next = !name
			? { title: "起个名字再建" }
			: [...name].length > TITLE_MAX
				? { title: `名称最多 ${TITLE_MAX} 字` }
				: [...about].length > DESCRIPTION_MAX
					? { description: `简介最多 ${DESCRIPTION_MAX} 字` }
					: null;
		setErrors(next ?? {});
		if (next) return;
		save.mutate(
			{ id: channel?.id, body: { title: name, description: about, bot_ids: [...botIDs] } },
			{
				onSuccess: () => {
					toast.success(channel ? "存好了" : `#${name} 建好了，已经在目录里`);
					onClose();
				},
			},
		);
	};
	const toggle = (id: string) =>
		setBotIDs((current) => {
			const next = new Set(current);
			if (!next.delete(id)) next.add(id);
			return next;
		});

	return (
		<form aria-label={channel ? `编辑 ${channel.title}` : "新建频道"} onSubmit={submit}>
			<EditorColumns
				previewTitle="聊天里看到的样子"
				preview={
					<div className="flex h-19 items-center gap-3 px-4.5">
						<ChannelMark />
						<span className="min-w-0 flex-1">
							<span className="flex items-baseline gap-2">
								<b className="truncate font-semibold">
									#{title.trim() || "频道名称"}
								</b>
								<span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
									{channel?.member_count ?? 0} 人
								</span>
							</span>
							<span className="block truncate text-sm text-muted-foreground">
								{description.trim() || "没写简介"}
							</span>
						</span>
					</div>
				}
			>
				<AdminField
					label="名称"
					autoFocus
					className="bg-card"
					value={title}
					max={TITLE_MAX}
					placeholder="如：大厅"
					error={errors.title}
					onChange={(value) => {
						setTitle(value);
						setErrors({});
					}}
				/>
				<AdminField
					label="简介"
					note="可以不填"
					className="bg-card"
					multiline
					value={description}
					max={DESCRIPTION_MAX}
					placeholder="一句话说明这里聊什么"
					error={errors.description}
					onChange={(value) => {
						setDescription(value);
						setErrors({});
					}}
				/>
				<fieldset className="mb-2">
					<legend className="px-1 pb-1 text-sm font-semibold">在场的灵伴</legend>
					{bots.isPending ? (
						<p className="px-1 text-sm text-muted-foreground">正在读有哪些灵伴</p>
					) : active.length + stopped.length === 0 ? (
						<p className="px-1 text-sm text-muted-foreground">
							{bots.isError ? "灵伴没加载出来，先存别的也行" : "还没有能请来的灵伴"}
						</p>
					) : (
						[...active, ...stopped].map((bot, index) => (
							<button
								key={bot.id}
								type="button"
								role="checkbox"
								aria-checked={botIDs.has(bot.id)}
								className="flex min-h-12.5 w-full items-center gap-2.75 rounded-2xl px-1 text-left font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
								onClick={() => toggle(bot.id)}
							>
								<BotMark />
								<span className="min-w-0 flex-1 leading-snug">
									<span className="block truncate">{bot.name}</span>
									{index >= active.length && (
										<span className="block text-[13px] font-normal text-muted-foreground">
											停用了，移出后不能再加
										</span>
									)}
								</span>
								<PickMark checked={botIDs.has(bot.id)} />
							</button>
						))
					)}
				</fieldset>
			</EditorColumns>
			<EditorFoot
				submitLabel={channel ? "保存" : "建好"}
				saving={save.isPending}
				onCancel={onClose}
				removal={
					channel && {
						label: "归档",
						question: `归档 #${channel.title}？从目录里消失，成员还能翻以前的，不能再说话。以后可以恢复。`,
						pending: archive.isPending,
						onConfirm: () =>
							archive.mutate(
								{ id: channel.id, archived: true },
								{
									onSuccess: () => {
										toast.success(`#${channel.title} 归档了`);
										onClose();
									},
								},
							),
					}
				}
			/>
		</form>
	);
}

export function ChannelMark() {
	return (
		<Avatar
			size={48}
			className="size-12.5 shrink-0 bg-selected"
			icon={<Hash className="size-6" />}
			alt=""
		/>
	);
}

export function BotMark() {
	return (
		<span
			aria-hidden="true"
			className="grid size-7.5 shrink-0 place-items-center rounded-full bg-selected text-primary"
		>
			<Bot className="size-4" />
		</span>
	);
}

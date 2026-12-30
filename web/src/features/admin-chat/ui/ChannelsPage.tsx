import type { ChatChannel } from "@features/chat/model/types";
import { ListBones } from "@features/chat/ui/ListStates";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { Pencil, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { useAdminChannels, useArchiveAdminChannel } from "../api/channels";
import { BotMark, ChannelEditor, ChannelMark } from "./ChannelEditor";
import { AdminNote, ChatAdminPage, SHEET } from "./ChatAdminPage";
import { EditableRow, RowList } from "./EditableRow";

const NEW = "new";

/** 公开频道：就地新建和编辑，归档的另列一块，随时能恢复。 */
export function ChannelsPage() {
	const channels = useAdminChannels();
	const restore = useArchiveAdminChannel();
	const [editing, setEditing] = useState<string | null>(null);
	const items = channels.data ?? [];
	const open = items.filter((channel) => !channel.archived_at);
	const archived = items.filter((channel) => channel.archived_at);
	const close = () => setEditing(null);
	const create = (
		<WaterButton onClick={() => setEditing(NEW)}>
			<Plus />
			新建频道
		</WaterButton>
	);

	return (
		<ChatAdminPage page="channels" action={channels.isSuccess && items.length > 0 && create}>
			{channels.isPending ? (
				<div className={cn(SHEET, "p-2")}>
					<ListBones count={5} />
				</div>
			) : channels.isError ? (
				<AdminNote
					title="频道没加载出来"
					detail="稍后再试一次"
					onRetry={() => void channels.refetch()}
				/>
			) : items.length === 0 && editing !== NEW ? (
				<AdminNote
					title="还没有频道"
					detail="建一个，比如「大厅」，登录的人都能在聊天里加入"
					action={create}
				/>
			) : (
				<>
					{(open.length > 0 || editing === NEW) && (
						<RowList aria-label="频道">
							{editing === NEW && (
								<EditableRow key={NEW} editor={<ChannelEditor onClose={close} />} />
							)}
							{open.map((channel) => (
								<EditableRow
									key={channel.id}
									summary={
										<ChannelRow
											channel={channel}
											onOpen={() =>
												setEditing((id) =>
													id === channel.id ? null : channel.id,
												)
											}
											action={
												<WaterButton
													iconOnly
													variant="ghost"
													aria-label={`编辑 ${channel.title}`}
													aria-expanded={editing === channel.id}
													onClick={() =>
														setEditing((id) =>
															id === channel.id ? null : channel.id,
														)
													}
												>
													<Pencil />
												</WaterButton>
											}
										/>
									}
									editor={
										editing === channel.id ? (
											<ChannelEditor channel={channel} onClose={close} />
										) : undefined
									}
								/>
							))}
						</RowList>
					)}
					{archived.length > 0 && (
						<>
							<h2 className="px-4 pt-5.5 pb-2.5 text-[15px] font-semibold text-muted-foreground">
								已归档
							</h2>
							<RowList aria-label="已归档的频道">
								{archived.map((channel) => (
									<EditableRow
										key={channel.id}
										summary={
											<ChannelRow
												channel={channel}
												action={
													<WaterButton
														size="sm"
														variant="soft"
														loading={
															restore.isPending &&
															restore.variables.id === channel.id
														}
														onClick={() =>
															restore.mutate(
																{ id: channel.id, archived: false },
																{
																	onSuccess: () =>
																		toast.success(
																			`#${channel.title} 又回到目录里了`,
																		),
																},
															)
														}
													>
														恢复
													</WaterButton>
												}
											/>
										}
									/>
								))}
							</RowList>
						</>
					)}
				</>
			)}
		</ChatAdminPage>
	);
}

const day = (value: string) =>
	new Date(value).toLocaleDateString("zh-CN", {
		year: new Date(value).getFullYear() === new Date().getFullYear() ? undefined : "numeric",
		month: "long",
		day: "numeric",
	});

function ChannelRow({
	channel,
	action,
	onOpen,
}: {
	channel: ChatChannel;
	action: ReactNode;
	onOpen?: () => void;
}) {
	const { archived_at, bots = [] } = channel;
	const text = (
		<>
			<b className="truncate font-semibold">#{channel.title}</b>
			<span className="truncate text-sm text-muted-foreground">
				{channel.description || "没写简介"}
			</span>
		</>
	);
	const textClass = "grid min-w-0 flex-1 content-center gap-0.5 self-stretch text-left";
	return (
		<div className="flex min-h-18.5 items-center gap-3 py-2.5 pr-1.5 pl-2.5 md:min-h-19.5 md:gap-3.75 md:pr-3 md:pl-3.5">
			<span className={cn(archived_at && "opacity-60")}>
				<ChannelMark />
			</span>
			{onOpen ? (
				<button
					type="button"
					className={cn(
						textClass,
						"rounded-2xl focus-visible:outline-2 focus-visible:outline-ring",
					)}
					onClick={onOpen}
				>
					{text}
				</button>
			) : (
				<div className={cn(textClass, archived_at && "opacity-60")}>{text}</div>
			)}
			{bots.length > 0 && (
				<span
					className="hidden shrink-0 md:flex"
					title={bots.map((b) => b.name).join("、")}
				>
					{bots.slice(0, 3).map((bot) => (
						<BotMark key={bot.id} />
					))}
					<span className="sr-only">灵伴：{bots.map((bot) => bot.name).join("、")}</span>
				</span>
			)}
			<span className="hidden w-32 shrink-0 text-right leading-snug tabular-nums md:block">
				<b className="font-semibold">{channel.member_count}</b> 人
				<span className="block text-[13px] text-muted-foreground">
					{archived_at ? `${day(archived_at)}归档` : `${day(channel.created_at)}建`}
				</span>
			</span>
			{action}
		</div>
	);
}

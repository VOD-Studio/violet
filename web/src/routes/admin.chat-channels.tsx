import {
	useAdminChannels,
	useArchiveAdminChannel,
} from "@features/admin-chat-channels/api/channels";
import { ChannelDialog } from "@features/admin-chat-channels/ui/ChannelDialog";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { PermissionGuard } from "@features/auth/ui/PermissionGuard";
import type { ChatChannel } from "@features/chat/model/types";
import { formatDateTime } from "@shared/lib/date";
import { createFileRoute } from "@tanstack/react-router";
import { Badge, Button, ConfirmDialog, Empty, iconProps, Skeleton } from "@violet/ui";
import { Hash, Plus } from "lucide-react";
import { useState } from "react";

export const Route = createFileRoute("/admin/chat-channels")({
	component: AdminChatChannelsPage,
});

/** 公开频道管理：新建、编辑名称简介与在场 Bot、归档与恢复。 */
function AdminChatChannelsPage() {
	const channels = useAdminChannels();
	const archive = useArchiveAdminChannel();
	const [editing, setEditing] = useState<ChatChannel | null>(null);
	const [dialogOpen, setDialogOpen] = useState(false);
	const [archiving, setArchiving] = useState<ChatChannel | null>(null);
	const items = channels.data ?? [];

	const openDialog = (channel: ChatChannel | null) => {
		setEditing(channel);
		setDialogOpen(true);
	};

	return (
		<PageShell
			title="聊天频道"
			description="公开频道对所有登录用户开放，无需邀请即可加入"
			action={
				<PermissionGuard permission="chat:channel-manage">
					<Button size="sm" onClick={() => openDialog(null)}>
						<Plus {...iconProps(14)} />
						新建频道
					</Button>
				</PermissionGuard>
			}
		>
			<PermissionGuard permission="chat:channel-manage">
				{channels.isLoading ? (
					<Skeleton className="h-24 rounded-xl" />
				) : channels.isError ? (
					<Empty title="频道列表加载失败" description="稍后再试。" />
				) : items.length === 0 ? (
					<Empty
						title="还没有频道"
						description="新建一个，如「大厅」，登录用户就能在聊天页加入。"
						action={<Button onClick={() => openDialog(null)}>新建频道</Button>}
					/>
				) : (
					<ul className="divide-y rounded-xl border">
						{items.map((channel) => (
							<li
								key={channel.id}
								className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3.5"
							>
								<Hash
									aria-hidden="true"
									className="mt-0.5 size-4 shrink-0 text-muted-foreground"
								/>
								<div className="min-w-0 flex-1 space-y-1">
									<div className="flex flex-wrap items-center gap-2">
										<span className="font-medium">{channel.title}</span>
										{channel.archived_at ? (
											<Badge tone="off">已归档</Badge>
										) : (
											<Badge tone="ok">公开</Badge>
										)}
									</div>
									{channel.description && (
										<p className="wrap-anywhere text-sm text-muted-foreground">
											{channel.description}
										</p>
									)}
									<p className="text-xs text-muted-foreground tabular-nums">
										{channel.member_count} 人在场
										{(channel.bots ?? []).length > 0 &&
											` · Bot：${(channel.bots ?? []).map((bot) => bot.name).join("、")}`}
										{" · "}
										{channel.archived_at
											? `${formatDateTime(channel.archived_at)} 归档`
											: `${formatDateTime(channel.created_at)} 创建`}
									</p>
								</div>
								<div className="flex gap-1">
									<Button
										size="sm"
										variant="ghost"
										onClick={() => openDialog(channel)}
									>
										编辑
									</Button>
									{channel.archived_at ? (
										<Button
											size="sm"
											variant="ghost"
											loading={
												archive.isPending &&
												archive.variables?.id === channel.id
											}
											onClick={() =>
												archive.mutate({ id: channel.id, archived: false })
											}
										>
											恢复
										</Button>
									) : (
										<Button
											size="sm"
											variant="ghost"
											onClick={() => setArchiving(channel)}
										>
											归档
										</Button>
									)}
								</div>
							</li>
						))}
					</ul>
				)}
			</PermissionGuard>

			<ChannelDialog open={dialogOpen} onOpenChange={setDialogOpen} channel={editing} />
			<ConfirmDialog
				open={archiving !== null}
				onOpenChange={(open) => !open && setArchiving(null)}
				title={`归档「${archiving?.title ?? ""}」？`}
				description="归档后频道从目录里消失，成员能看历史但不能再发言，新用户也不能加入；之后可以恢复。"
				confirmLabel="归档"
				destructive={false}
				loading={archive.isPending}
				onConfirm={() => {
					if (!archiving) return;
					archive.mutate(
						{ id: archiving.id, archived: true },
						{ onSettled: () => setArchiving(null) },
					);
				}}
			/>
		</PageShell>
	);
}

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Badge, Input, WaterButton, WaterDialog } from "@violet/ui";
import { useState } from "react";
import { toast } from "sonner";
import { changeFederation, inviteRemoteMember, openFederatedDM } from "../api/federation";
import { chatKeys } from "../api/keys";
import type { ChatConversation } from "../model/types";
import { FederationAddressButton } from "./FederationAddress";
import { FederationPollDialog } from "./FederationPoll";

export function FederatedDirectMessageButton({
	address,
	onOpenConversation,
}: {
	address: string;
	onOpenConversation: (id: string) => void;
}) {
	const client = useQueryClient();
	const direct = useMutation({
		mutationFn: openFederatedDM,
		onSuccess: async (room) => {
			await client.invalidateQueries({ queryKey: chatKeys.conversations() });
			onOpenConversation(room.local_room_id);
		},
		onError: (error) => toast.error(error.message),
	});
	return (
		<WaterButton
			size="sm"
			variant="ghost"
			disabled={direct.isPending}
			onClick={() => direct.mutate(address)}
		>
			私聊
		</WaterButton>
	);
}

export function RoomFederationSettings({
	conversation,
	canControl,
}: {
	conversation: ChatConversation;
	canControl: boolean;
}) {
	const [invite, setInvite] = useState({ address: "", txnID: "" });
	const [confirming, setConfirming] = useState(false);
	const [creatingPoll, setCreatingPoll] = useState(false);
	const client = useQueryClient();
	const change = useMutation({
		mutationFn: (enable: boolean) => changeFederation(conversation.id, enable),
		onSuccess: async () => {
			await Promise.all([
				client.invalidateQueries({ queryKey: chatKeys.conversation(conversation.id) }),
				client.invalidateQueries({ queryKey: chatKeys.conversations() }),
			]);
			setConfirming(false);
		},
	});
	const inviteMember = useMutation({
		mutationFn: ({ address, txnID }: typeof invite) =>
			inviteRemoteMember(conversation.id, address.trim(), txnID),
		onSuccess: () => {
			setInvite({ address: "", txnID: "" });
			toast.success("邀请已提交给边车");
		},
	});
	const room = conversation.federation;
	if (!room) return null;
	const canChange = conversation.kind === "room" && canControl && room.role !== "mirror";
	const canInvite = canChange && room.federated && !room.read_only && room.role === "owner";
	const canPoll =
		conversation.kind === "room" && room.federated && !room.read_only && room.role === "owner";

	return (
		<section aria-label="聊天联邦" className="border-t border-border pt-4">
			<div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-muted/35 p-3.5">
				<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
					<h3 className="mr-auto text-sm font-medium text-foreground">聊天联邦</h3>
					<Badge tone={room.read_only || !room.federated ? "off" : "ok"}>
						{room.read_only ? "已归档" : room.federated ? "已开启" : "未开启"}
					</Badge>
					<FederationAddressButton />
				</div>
				{(canPoll || (canChange && !room.read_only)) && (
					<div className="flex flex-wrap items-center gap-2">
						{canPoll && (
							<WaterButton
								size="sm"
								variant="soft"
								onClick={() => setCreatingPoll(true)}
							>
								发起投票
							</WaterButton>
						)}
						{canChange && !room.read_only && (
							<WaterButton
								size="sm"
								variant={room.federated ? "soft" : "soft"}
								disabled={change.isPending}
								onClick={() => setConfirming(true)}
							>
								{room.federated ? "退出联邦" : "开启联邦"}
							</WaterButton>
						)}
					</div>
				)}
				{canInvite && (
					<form
						className="grid gap-2 border-t border-border/70 pt-3"
						onSubmit={(event) => {
							event.preventDefault();
							if (invite.address.trim()) inviteMember.mutate(invite);
						}}
					>
						<Input
							aria-label="远端用户联邦地址"
							placeholder="用户 ID@站点域名"
							value={invite.address}
							onChange={(event) =>
								setInvite({
									address: event.target.value,
									txnID: crypto.randomUUID(),
								})
							}
						/>
						{inviteMember.error && (
							<p role="alert" className="text-xs text-destructive">
								{inviteMember.error.message}
							</p>
						)}
						<WaterButton
							variant="soft"
							size="sm"
							type="submit"
							className="justify-self-end"
							disabled={!invite.address.trim() || inviteMember.isPending}
						>
							邀请远端用户
						</WaterButton>
					</form>
				)}
			</div>
			{creatingPoll && (
				<FederationPollDialog
					roomID={conversation.id}
					onClose={() => setCreatingPoll(false)}
				/>
			)}
			{confirming && (
				<WaterDialog
					className="chat-lake"
					open
					onOpenChange={(open) => {
						if (!open && !change.isPending) setConfirming(false);
					}}
					size="sm"
					title={room.federated ? "退出联邦" : "开启联邦"}
					description={
						room.federated
							? "退出后会话归档，成员仍能查看历史。"
							: "开启后可邀请其他站点的用户。联邦从开启后的消息开始同步。"
					}
					footer={
						<WaterButton
							variant="soft"
							disabled={change.isPending}
							onClick={() => change.mutate(!room.federated)}
						>
							{room.federated ? "退出联邦" : "开启联邦"}
						</WaterButton>
					}
				>
					{change.error && (
						<p role="alert" className="text-xs text-destructive">
							{change.error.message}
						</p>
					)}
				</WaterDialog>
			)}
		</section>
	);
}

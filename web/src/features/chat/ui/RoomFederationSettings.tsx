import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Input, Modal, Switch } from "@violet/ui";
import { useId, useState } from "react";
import { toast } from "sonner";
import {
	changeFederation,
	fetchFederationSettings,
	inviteRemoteMember,
	openFederatedDM,
	updateFederationSettings,
} from "../api/federation";
import { chatKeys } from "../api/keys";
import { useChatSettings } from "../api/queries";
import type { ChatConversation } from "../model/types";

const settingsKey = ["chat", "federation-settings"] as const;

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
		<Button
			size="sm"
			variant="ghost"
			disabled={direct.isPending}
			onClick={() => direct.mutate(address)}
		>
			私聊
		</Button>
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
	const addressID = useId();
	const allowDMID = useId();
	const shareReadID = useId();
	const sharePresenceID = useId();
	const client = useQueryClient();
	const chatSettings = useChatSettings();
	const settings = useQuery({ queryKey: settingsKey, queryFn: fetchFederationSettings });
	const privacy = useMutation({
		mutationFn: updateFederationSettings,
		onSuccess: (value) => client.setQueryData(settingsKey, value),
	});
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

	return (
		<section aria-label="聊天联邦" className="flex flex-col gap-3">
			<p className="text-xs text-muted-foreground">
				{room.read_only ? "联邦会话已归档" : room.federated ? "联邦已开启" : "联邦未开启"}
			</p>
			{canChange && !room.read_only && (
				<Button
					size="sm"
					variant="secondary"
					disabled={change.isPending}
					onClick={() => setConfirming(true)}
				>
					{room.federated ? "退出联邦" : "开启联邦"}
				</Button>
			)}
			{confirming && (
				<Modal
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
						<Button
							disabled={change.isPending}
							onClick={() => change.mutate(!room.federated)}
						>
							{room.federated ? "退出联邦" : "开启联邦"}
						</Button>
					}
				>
					{change.error && <p role="alert">{change.error.message}</p>}
				</Modal>
			)}
			{conversation.kind === "room" && room.federated && room.role === "owner" && (
				<form
					className="flex flex-wrap gap-2"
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
							setInvite({ address: event.target.value, txnID: crypto.randomUUID() })
						}
					/>
					<Button size="sm" type="submit" disabled={inviteMember.isPending}>
						邀请远端用户
					</Button>
					{inviteMember.error && <p role="alert">{inviteMember.error.message}</p>}
				</form>
			)}
			{settings.data && (
				<>
					<label className="flex flex-col gap-2" htmlFor={addressID}>
						我的联邦地址
						<Input id={addressID} value={settings.data.address} readOnly />
					</label>
					<label className="flex items-center justify-between gap-2" htmlFor={allowDMID}>
						允许共同房间的远端用户发起私聊
						<Switch
							id={allowDMID}
							checked={settings.data.allow_federated_dm}
							disabled={privacy.isPending}
							onCheckedChange={(allow) =>
								privacy.mutate({ allow_federated_dm: allow })
							}
						/>
					</label>
					<label
						className="flex items-center justify-between gap-2"
						htmlFor={sharePresenceID}
					>
						{chatSettings.data?.hide_online
							? "同步联邦在线状态（隐身中）"
							: "同步联邦在线状态"}
						<Switch
							id={sharePresenceID}
							checked={
								settings.data.share_presence && !chatSettings.data?.hide_online
							}
							disabled={privacy.isPending || chatSettings.data?.hide_online}
							onCheckedChange={(share) => privacy.mutate({ share_presence: share })}
						/>
					</label>
					<label
						className="flex items-center justify-between gap-2"
						htmlFor={shareReadID}
					>
						同步联邦消息已读状态
						<Switch
							id={shareReadID}
							checked={settings.data.share_read_receipts}
							disabled={privacy.isPending}
							onCheckedChange={(share) =>
								privacy.mutate({ share_read_receipts: share })
							}
						/>
					</label>
				</>
			)}
			{privacy.error && <p role="alert">{privacy.error.message}</p>}
		</section>
	);
}

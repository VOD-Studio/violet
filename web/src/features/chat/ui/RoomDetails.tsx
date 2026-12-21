/**
 * 会话详情抽屉：成员管理、邀请、通知设置与离开会话。
 */

import { useMutation } from "@tanstack/react-query";
import { Button, Input, iconProps, List, Switch, Tag } from "@violet/ui";

import { Bot, Hand, LogOut, Plus, ShieldCheck, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { fetchChatUser } from "../api/client";
import { submitFederationAction } from "../api/federation";
import {
	useBotCommands,
	useInviteChatMember,
	useLeaveChatConversation,
	useRemoveChatMember,
	useRenameChatConversation,
	useSetBotSpeaking,
	useSetChatMuted,
} from "../api/queries";

import type { ChatConversation, ChatMember } from "../model/types";
import { ChatMemberRow, RemoveMemberButton } from "./ChatMemberRow";
import { ChatNotificationSettings } from "./ChatNotificationSettings";
import { ConversationDetailsFrame } from "./ConversationDetailsFrame";
import { FederatedDirectMessageButton, RoomFederationSettings } from "./RoomFederationSettings";

export interface RoomDetailsProps {
	open: boolean;
	/** 当前会话。 */
	conversation: ChatConversation;
	/** 当前用户 ID。 */
	currentUserID: string;
	/** 当前有效成员。 */
	members: ChatMember[];
	/** 关闭详情抽屉。 */
	onClose: () => void;
	onOpenConversation?: (id: string) => void;
}

/** 详情会话随 Sheet 内容挂载，关闭动画结束后释放。 */
export function RoomDetails(props: RoomDetailsProps) {
	const leave = useLeaveChatConversation();
	return (
		<ConversationDetailsFrame
			open={props.open}
			onClose={props.onClose}
			footer={
				<Button
					className="w-full"
					disabled={leave.isPending}
					onClick={async () => {
						try {
							await leave.mutateAsync(props.conversation.id);
							props.onClose();
						} catch {
							toast.error("无法离开会话", { description: "请稍后重试" });
						}
					}}
					variant="destructive"
					size="sm"
				>
					<LogOut {...iconProps(14)} />
					离开会话
				</Button>
			}
		>
			<RoomDetailsContent {...props} />
		</ConversationDetailsFrame>
	);
}

function RoomDetailsContent({
	open,
	conversation,
	currentUserID,
	members,
	onOpenConversation,
}: RoomDetailsProps) {
	const [title, setTitle] = useState(conversation.title);
	const [inviteUsername, setInviteUsername] = useState("");
	const rename = useRenameChatConversation();
	const invite = useInviteChatMember();
	const remove = useRemoveChatMember();
	const mute = useSetChatMuted();
	const speaking = useSetBotSpeaking();
	const botCommands = useBotCommands(conversation.id);
	const currentMember = members.find((member) => member.user.id === currentUserID);
	const people = members.filter((member) => !member.user.is_bot);
	const roles = members.filter((member) => member.user.is_bot);
	const descriptions = new Map(
		(botCommands.data?.bots ?? []).map((bot) => [bot.bot_user_id, bot.description]),
	);
	const readOnly = conversation.federation?.read_only ?? false;
	const isOwner = currentMember?.role === "owner" && !readOnly;
	const canPat =
		currentMember &&
		conversation.kind === "room" &&
		conversation.federation?.federated &&
		!readOnly;
	useEffect(() => {
		if (!open) return;
		setTitle(conversation.title);
		setInviteUsername("");
	}, [conversation.title, open]);

	const saveTitle = async () => {
		if (conversation.kind !== "room" || !title.trim() || title === conversation.title) {
			return;
		}
		await rename.mutateAsync({ id: conversation.id, title: title.trim() });
	};

	const inviteUser = async () => {
		if (!inviteUsername.trim()) {
			return;
		}
		try {
			const user = await fetchChatUser(inviteUsername.trim());
			await invite.mutateAsync({ id: conversation.id, userId: user.id });
			setInviteUsername("");
			toast.success("成员已加入房间");
		} catch {
			toast.error("邀请失败", { description: "请确认用户名" });
		}
	};

	return (
		<>
			{conversation.kind === "room" && isOwner && (
				<section aria-label="房间名称" className="space-y-2">
					<p className="text-xs font-medium text-muted-foreground">房间名称</p>
					<Input
						aria-label="房间名称"
						value={title}
						onBlur={() => void saveTitle()}
						onChange={(event) => setTitle(event.target.value)}
					/>
				</section>
			)}
			{roles.length > 0 && (
				<section aria-label="在场的角色">
					<div className="mb-2 flex items-center justify-between">
						<p className="text-xs font-medium text-muted-foreground">
							在场的角色 · {roles.length}
						</p>
						<Bot {...iconProps(14, "text-muted-foreground")} />
					</div>
					{botCommands.isError && (
						<p className="mb-2 text-[11px] text-muted-foreground">
							角色简介暂时无法加载
						</p>
					)}
					<List>
						{roles.map((member) => (
							<ChatMemberRow
								key={member.user.id}
								member={member}
								subtitle={
									descriptions.get(member.user.id) || `@${member.user.username}`
								}
								trailing={
									<>
										{isOwner ? (
											<Switch
												aria-label={`允许 ${member.user.display_name} 发言`}
												checked={member.can_speak}
												disabled={speaking.isPending}
												onCheckedChange={(allowed) =>
													speaking.mutate({
														id: conversation.id,
														userId: member.user.id,
														allowed,
													})
												}
											/>
										) : (
											!member.can_speak && (
												<span className="text-[11px] text-muted-foreground">
													已禁言
												</span>
											)
										)}
										{isOwner && (
											<RemoveMemberButton
												disabled={remove.isPending}
												member={member}
												onRemove={() =>
													remove.mutate({
														id: conversation.id,
														userId: member.user.id,
													})
												}
											/>
										)}
									</>
								}
							/>
						))}
					</List>
				</section>
			)}

			<section aria-label="成员列表">
				<div className="mb-2 flex items-center justify-between">
					<p className="text-xs font-medium text-muted-foreground">
						成员 · {people.length}
					</p>
					<Users {...iconProps(14, "text-muted-foreground")} />
				</div>
				<List>
					{people.map((member) => (
						<ChatMemberRow
							key={member.user.id}
							member={member}
							subtitle={`@${member.user.username}`}
							trailing={
								<>
									{member.user.is_site_owner && (
										<Tag size="sm" tone="accent">
											站长
										</Tag>
									)}
									{canPat && member.user.id !== currentUserID && (
										<PatMemberButton roomID={conversation.id} member={member} />
									)}
									{member.user.federation_id &&
										conversation.kind === "room" &&
										conversation.federation?.federated &&
										onOpenConversation && (
											<FederatedDirectMessageButton
												address={member.user.federation_id}
												onOpenConversation={onOpenConversation}
											/>
										)}
									{member.role === "owner" ? (
										<ShieldCheck className="size-4 shrink-0 text-muted-foreground" />
									) : (
										isOwner && (
											<RemoveMemberButton
												disabled={remove.isPending}
												member={member}
												onRemove={() =>
													remove.mutate({
														id: conversation.id,
														userId: member.user.id,
													})
												}
											/>
										)
									)}
								</>
							}
						/>
					))}
				</List>
			</section>

			{conversation.kind === "room" && currentMember && !readOnly && (
				<section aria-label="邀请成员" className="border-t border-border pt-4">
					<p className="mb-2 text-xs font-medium text-muted-foreground">邀请成员</p>
					<div className="flex items-center gap-2">
						<Input
							aria-label="邀请用户名"
							classNames={{ control: "min-w-0 flex-1" }}
							onChange={(event) => setInviteUsername(event.target.value)}
							onKeyDown={(event) => event.key === "Enter" && void inviteUser()}
							placeholder="username"
							value={inviteUsername}
						/>
						<Button
							disabled={invite.isPending}
							onClick={() => void inviteUser()}
							iconOnly
							size="md"
							aria-label="邀请成员"
						>
							<Plus className="size-4" />
						</Button>
					</div>
					<p className="mt-2 text-xs text-muted-foreground">所有成员都可以邀请新成员</p>
				</section>
			)}

			{conversation.federation && (
				<RoomFederationSettings conversation={conversation} canControl={isOwner} />
			)}

			<ChatNotificationSettings
				muted={currentMember?.is_muted ?? false}
				onMute={(muted) => mute.mutate({ id: conversation.id, muted })}
			/>
		</>
	);
}

interface PatMemberButtonProps {
	roomID: string;
	member: ChatMember;
}

function PatMemberButton({ roomID, member }: PatMemberButtonProps) {
	const pat = useMutation({
		mutationFn: () =>
			submitFederationAction(
				roomID,
				{ kind: "pat", target_id: member.user.id },
				crypto.randomUUID(),
			),
		onError: (error) => toast.error(error.message),
	});
	return (
		<Button
			iconOnly
			size="sm"
			variant="ghost"
			aria-label={`拍一拍 ${member.user.display_name}`}
			title="拍一拍"
			disabled={pat.isPending}
			onClick={() => pat.mutate()}
		>
			<Hand {...iconProps(14)} />
		</Button>
	);
}

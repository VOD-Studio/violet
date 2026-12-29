/**
 * 会话详情抽屉：成员管理、禁言与房间角色、邀请、通知设置与离开会话。
 */

import { useMutation } from "@tanstack/react-query";
import {
	Button,
	Dialog,
	DialogBody,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	Input,
	iconProps,
	List,
	Switch,
	Tag,
} from "@violet/ui";
import {
	Bot,
	Hand,
	LogOut,
	MoreHorizontal,
	Plus,
	Shield,
	ShieldCheck,
	ShieldOff,
	UserMinus,
	Users,
	Volume2,
	VolumeX,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { fetchChatUser } from "../api/client";
import { submitFederationAction } from "../api/federation";
import {
	useInviteChatMember,
	useLeaveChatConversation,
	useRemoveChatMember,
	useRenameChatConversation,
	useSetBotSpeaking,
	useSetChatMuted,
	useSetMemberRole,
	useSetMemberSilenced,
} from "../api/queries";
import type { ChatConversation, ChatMember } from "../model/types";
import { ChatMemberRow, RemoveMemberButton } from "./ChatMemberRow";
import { ChatNotificationSettings } from "./ChatNotificationSettings";
import { ConversationDetailsFrame } from "./ConversationDetailsFrame";
import { FederatedDirectMessageButton, RoomFederationSettings } from "./RoomFederationSettings";
import { formatSilenceUntil, isMemberSilenced, UserSiteBadges } from "./UserSiteBadges";

export interface RoomDetailsProps {
	open: boolean;
	/** 当前会话。 */
	conversation: ChatConversation;
	/** 当前用户 ID。 */
	currentUserID: string;
	/** 当前有效成员。 */
	members: ChatMember[];
	/** 当前用户是否持有 chat:manage 权限，用于在公开频道中禁言成员。 */
	canManageChannel?: boolean;
	/** 关闭详情抽屉。 */
	onClose: () => void;
	onOpenConversation?: (id: string) => void;
}

const SILENCE_PRESETS: readonly { label: string; seconds: number | null }[] = [
	{ label: "10 分钟", seconds: 600 },
	{ label: "1 小时", seconds: 3600 },
	{ label: "1 天", seconds: 86400 },
	{ label: "永久", seconds: null },
];

function silenceStatusLine(member: ChatMember): string | undefined {
	if (!isMemberSilenced(member)) {
		return undefined;
	}
	const timing = member.silenced_until
		? `${formatSilenceUntil(member.silenced_until)}解除`
		: "永久禁言";
	const reason = member.silenced_reason?.trim();
	return reason ? `${timing} · ${reason}` : timing;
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
	canManageChannel = false,
	onOpenConversation,
}: RoomDetailsProps) {
	const [title, setTitle] = useState(conversation.title);
	const [inviteUsername, setInviteUsername] = useState("");
	const [silenceTarget, setSilenceTarget] = useState<ChatMember | null>(null);
	const rename = useRenameChatConversation();
	const invite = useInviteChatMember();
	const remove = useRemoveChatMember();
	const mute = useSetChatMuted();
	const speaking = useSetBotSpeaking();
	const silenceMember = useSetMemberSilenced();
	const setRole = useSetMemberRole();

	const currentMember = members.find((member) => member.user.id === currentUserID);
	const people = members.filter((member) => !member.user.is_bot);
	const roles = members.filter((member) => member.user.is_bot);
	const readOnly = Boolean(conversation.archived_at || conversation.federation?.read_only);
	const isMirrorRoom = Boolean(
		conversation.federation?.federated && conversation.federation.role === "mirror",
	);
	const canModerate = !readOnly && !isMirrorRoom;
	const isOwner = currentMember?.role === "owner" && canModerate;
	const isRoomAdmin =
		currentMember?.role === "admin" && conversation.kind === "room" && canModerate;
	const canModerateChannel =
		conversation.kind === "channel" &&
		canModerate &&
		(canManageChannel || currentMember?.role === "owner");
	const canPat =
		currentMember &&
		!isMemberSilenced(currentMember) &&
		conversation.kind === "room" &&
		conversation.federation?.federated &&
		!readOnly;

	useEffect(() => {
		if (!open) return;
		setTitle(conversation.title);
		setInviteUsername("");
		setSilenceTarget(null);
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

	const canSilenceTarget = (target: ChatMember): boolean => {
		if (target.user.id === currentUserID || target.role === "owner") {
			return false;
		}
		if (conversation.kind === "channel") {
			return canModerateChannel;
		}
		if (conversation.kind === "room") {
			return isOwner || (isRoomAdmin && target.role === "member");
		}
		return false;
	};

	const canChangeTargetRole = (target: ChatMember): boolean =>
		isOwner &&
		conversation.kind === "room" &&
		!target.user.is_bot &&
		target.user.id !== currentUserID &&
		target.role !== "owner";

	const canRemoveTarget = (target: ChatMember): boolean =>
		conversation.kind === "room" &&
		target.user.id !== currentUserID &&
		target.role !== "owner" &&
		(isOwner || (isRoomAdmin && target.role === "member"));

	const moderationBusy =
		silenceMember.isPending || setRole.isPending || remove.isPending || speaking.isPending;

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
					<List>
						{roles.map((member) => {
							const silenced = isMemberSilenced(member);
							const showLocalSwitch = isOwner && !member.user.federation_id;
							const allowSilence = !showLocalSwitch && canSilenceTarget(member);
							const allowRemove = canRemoveTarget(member);
							return (
								<ChatMemberRow
									key={member.user.id}
									member={member}
									subtitle={
										member.description ||
										(member.user.federation_id ?? `@${member.user.username}`)
									}
									statusText={
										showLocalSwitch ? undefined : silenceStatusLine(member)
									}
									trailing={
										<>
											{/* 本站机器人由房主用快捷开关控制；外站机器人或房管走成员治理菜单 */}
											{showLocalSwitch ? (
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
												silenced && (
													<Tag
														size="sm"
														className="bg-destructive/12 text-destructive"
													>
														已禁言
													</Tag>
												)
											)}
											{showLocalSwitch && allowRemove ? (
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
											) : allowSilence || allowRemove ? (
												<MemberModerationMenu
													member={member}
													silenced={silenced}
													busy={moderationBusy}
													canSilence={allowSilence}
													canChangeRole={false}
													canRemove={allowRemove}
													onOpenSilence={() => setSilenceTarget(member)}
													onUnmute={() =>
														silenceMember.mutate({
															id: conversation.id,
															userId: member.user.id,
															silenced: false,
														})
													}
													onToggleRole={() => {}}
													onRemove={() =>
														remove.mutate({
															id: conversation.id,
															userId: member.user.id,
														})
													}
												/>
											) : null}
										</>
									}
								/>
							);
						})}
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
					{people.map((member) => {
						const silenced = isMemberSilenced(member);
						const allowSilence = canSilenceTarget(member);
						const allowRole = canChangeTargetRole(member);
						const allowRemove = canRemoveTarget(member);
						return (
							<ChatMemberRow
								key={member.user.id}
								member={member}
								subtitle={`@${member.user.username}`}
								statusText={silenceStatusLine(member)}
								trailing={
									<>
										<UserSiteBadges user={member.user} />
										{conversation.kind === "room" &&
											member.role === "owner" && (
												<Tag
													size="sm"
													tone="neutral"
													icon={<ShieldCheck {...iconProps(12)} />}
												>
													房主
												</Tag>
											)}
										{conversation.kind === "room" &&
											member.role === "admin" && (
												<Tag
													size="sm"
													tone="neutral"
													icon={<Shield {...iconProps(12)} />}
												>
													房管
												</Tag>
											)}
										{silenced && (
											<Tag
												size="sm"
												className="bg-destructive/12 text-destructive"
											>
												已禁言
											</Tag>
										)}
										{canPat && member.user.id !== currentUserID && (
											<PatMemberButton
												roomID={conversation.id}
												member={member}
											/>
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
										{(allowSilence || allowRole || allowRemove) && (
											<MemberModerationMenu
												member={member}
												silenced={silenced}
												busy={moderationBusy}
												canSilence={allowSilence}
												canChangeRole={allowRole}
												canRemove={allowRemove}
												onOpenSilence={() => setSilenceTarget(member)}
												onUnmute={() =>
													silenceMember.mutate({
														id: conversation.id,
														userId: member.user.id,
														silenced: false,
													})
												}
												onToggleRole={() =>
													setRole.mutate({
														id: conversation.id,
														userId: member.user.id,
														role:
															member.role === "admin"
																? "member"
																: "admin",
													})
												}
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
						);
					})}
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

			<SilenceMemberDialog
				member={silenceTarget}
				pending={silenceMember.isPending}
				onClose={() => setSilenceTarget(null)}
				onConfirm={async (durationSeconds, reason) => {
					if (!silenceTarget) return;
					await silenceMember.mutateAsync({
						id: conversation.id,
						userId: silenceTarget.user.id,
						silenced: true,
						duration_seconds: durationSeconds,
						reason: reason.trim() || undefined,
					});
					toast.success(`已禁言 ${silenceTarget.user.display_name}`);
					setSilenceTarget(null);
				}}
			/>
		</>
	);
}

interface MemberModerationMenuProps {
	member: ChatMember;
	silenced: boolean;
	busy: boolean;
	canSilence: boolean;
	canChangeRole: boolean;
	canRemove: boolean;
	onOpenSilence: () => void;
	onUnmute: () => void;
	onToggleRole: () => void;
	onRemove: () => void;
}

function MemberModerationMenu({
	member,
	silenced,
	busy,
	canSilence,
	canChangeRole,
	canRemove,
	onOpenSilence,
	onUnmute,
	onToggleRole,
	onRemove,
}: MemberModerationMenuProps) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					iconOnly
					size="sm"
					variant="ghost"
					aria-label={`管理 ${member.user.display_name}`}
					disabled={busy}
				>
					<MoreHorizontal {...iconProps(16)} />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				{canSilence &&
					(silenced ? (
						<DropdownMenuItem onSelect={onUnmute}>
							<Volume2 {...iconProps(14)} />
							解除禁言
						</DropdownMenuItem>
					) : (
						<DropdownMenuItem onSelect={onOpenSilence}>
							<VolumeX {...iconProps(14)} />
							禁言成员…
						</DropdownMenuItem>
					))}
				{canChangeRole && (
					<DropdownMenuItem onSelect={onToggleRole}>
						{member.role === "admin" ? (
							<>
								<ShieldOff {...iconProps(14)} />
								取消房间管理员
							</>
						) : (
							<>
								<Shield {...iconProps(14)} />
								设为房间管理员
							</>
						)}
					</DropdownMenuItem>
				)}
				{canRemove && (canSilence || canChangeRole) && <DropdownMenuSeparator />}
				{canRemove && (
					<DropdownMenuItem variant="destructive" onSelect={onRemove}>
						<UserMinus {...iconProps(14)} />
						移出房间
					</DropdownMenuItem>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

interface SilenceMemberDialogProps {
	member: ChatMember | null;
	pending: boolean;
	onClose: () => void;
	onConfirm: (durationSeconds: number | null, reason: string) => Promise<void>;
}

function SilenceMemberDialog({ member, pending, onClose, onConfirm }: SilenceMemberDialogProps) {
	const [duration, setDuration] = useState<number | null>(3600);
	const [reason, setReason] = useState("");

	useEffect(() => {
		if (member) {
			setDuration(3600);
			setReason("");
		}
	}, [member]);

	return (
		<Dialog open={Boolean(member)} onOpenChange={(next) => !next && !pending && onClose()}>
			<DialogContent size="sm" aria-describedby={undefined}>
				<DialogHeader>
					<DialogTitle>禁言 {member?.user.display_name ?? ""}</DialogTitle>
				</DialogHeader>
				<DialogBody className="space-y-4">
					<div className="space-y-2">
						<p className="text-xs font-medium text-muted-foreground">禁言时长</p>
						<div
							className="grid grid-cols-2 gap-2"
							role="radiogroup"
							aria-label="禁言时长"
						>
							{SILENCE_PRESETS.map((preset) => {
								const selected = duration === preset.seconds;
								return (
									<Button
										key={preset.label}
										type="button"
										role="radio"
										aria-checked={selected}
										size="sm"
										variant={selected ? "primary" : "outline"}
										onClick={() => setDuration(preset.seconds)}
									>
										{preset.label}
									</Button>
								);
							})}
						</div>
					</div>
					<div className="space-y-2">
						<p className="text-xs font-medium text-muted-foreground">原因（选填）</p>
						<Input
							aria-label="禁言原因"
							maxLength={200}
							placeholder="将显示在系统消息与对方提示栏"
							value={reason}
							onChange={(event) => setReason(event.target.value)}
						/>
					</div>
				</DialogBody>
				<DialogFooter>
					<Button variant="ghost" size="sm" disabled={pending} onClick={onClose}>
						取消
					</Button>
					<Button
						variant="destructive"
						size="sm"
						disabled={pending}
						onClick={() => void onConfirm(duration, reason)}
					>
						确认禁言
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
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

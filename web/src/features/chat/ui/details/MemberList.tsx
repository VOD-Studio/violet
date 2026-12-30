import { SwitchRow } from "@shared/ui/switch-row";
import { Popover, PopoverTrigger, WaterButton } from "@violet/ui";
import { cn } from "cn";
import { BarChart3, LogOut, MoreHorizontal, Plus } from "lucide-react";
import { type ReactNode, type Ref, useState } from "react";
import { toast } from "sonner";
import { useLeaveChatConversation, useSetBotSpeaking } from "../../api/queries";
import { memberRights } from "../../lib/member-rights";
import { resolveOnline, useChatPresenceStore } from "../../model/chat-presence-store";
import type { ChatConversation, ChatMember, ChatUser } from "../../model/types";
import { BotTag } from "../BotTag";
import { ChatAvatar } from "../ChatAvatar";
import { FederationPollDialog } from "../FederationPoll";
import { LakePopover } from "../lake/LakePopover";
import { isMemberSilenced, UserSiteBadges } from "../UserSiteBadges";
import { MemberCard, memberStatus, RoleTag } from "./MemberCard";

const ROW =
	"flex min-h-14.5 w-full items-center gap-3 rounded-2xl text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
const ORDER = { owner: 0, admin: 1, member: 2 } as const;

export interface MemberListProps {
	conversation: ChatConversation;
	currentUserID: string;
	members: readonly ChatMember[];
	canManageChannel: boolean;
	inviteRef: Ref<HTMLButtonElement>;
	/** 省略时不能拉人。 */
	onInvite?: () => void;
	onOpenConversation?: (id: string) => void;
	onMention?: (user: ChatUser) => void;
	onLeft: () => void;
}

/** 会话里的人和灵伴，房主房管排前面；点一行打开成员卡。 */
export function MemberList({
	conversation,
	currentUserID,
	members,
	canManageChannel,
	inviteRef,
	onInvite,
	onOpenConversation,
	onMention,
	onLeft,
}: MemberListProps) {
	const overrides = useChatPresenceStore((state) => state.overrides);
	const speaking = useSetBotSpeaking();
	const [polling, setPolling] = useState(false);
	const me = members.find(({ user }) => user.id === currentUserID);
	const sorted = [...members].sort((a, b) => ORDER[a.role] - ORDER[b.role]);
	const { federation } = conversation;
	const canPoll =
		conversation.kind === "room" &&
		federation?.federated &&
		!federation.read_only &&
		federation.role === "owner";

	return (
		<>
			<ul aria-label="成员">
				{sorted.map((member) => {
					const { user } = member;
					const online =
						user.id === currentUserID ||
						resolveOnline(overrides, user.id, member.online);
					const rights = memberRights({ conversation, me, canManageChannel }, member);
					return (
						<li key={user.id}>
							<MemberRow
								conversation={conversation}
								member={member}
								online={online}
								self={user.id === currentUserID}
								rights={rights}
								onOpenConversation={onOpenConversation}
								onMention={onMention}
							/>
							{rights.speaking && (
								<SwitchRow
									className="-mt-2 min-h-11 pl-13 text-sm"
									title="让它在这里说话"
									checked={member.can_speak}
									disabled={speaking.isPending}
									onCheckedChange={(allowed) =>
										speaking.mutate({
											id: conversation.id,
											userId: user.id,
											allowed,
										})
									}
								/>
							)}
						</li>
					);
				})}
			</ul>
			{onInvite && (
				<ActionRow ref={inviteRef} icon={<Plus />} onClick={onInvite}>
					邀请人进来
				</ActionRow>
			)}
			{canPoll && (
				<ActionRow icon={<BarChart3 />} onClick={() => setPolling(true)}>
					发起投票
				</ActionRow>
			)}
			{conversation.kind !== "saved" && (
				<LeaveRow
					id={conversation.id}
					kind={conversation.kind}
					owner={me?.role === "owner" && members.length > 1}
					onLeft={onLeft}
				/>
			)}
			{polling && (
				<FederationPollDialog roomID={conversation.id} onClose={() => setPolling(false)} />
			)}
		</>
	);
}

interface MemberRowProps {
	conversation: ChatConversation;
	member: ChatMember;
	online: boolean;
	self: boolean;
	rights: ReturnType<typeof memberRights>;
	onOpenConversation?: (id: string) => void;
	onMention?: (user: ChatUser) => void;
}

function MemberRow({ self, ...card }: MemberRowProps) {
	const { member, online, rights } = card;
	const [open, setOpen] = useState(false);
	const { user } = member;
	const silenced = !rights.speaking && isMemberSilenced(member);
	const body = (
		<>
			<span className={cn("relative shrink-0", silenced && "opacity-60 grayscale-85")}>
				<ChatAvatar user={user} linked={false} className="size-10" />
				{online && !user.is_bot && (
					<span
						aria-hidden="true"
						className="absolute -right-px -bottom-px size-3.25 rounded-full border-3 border-card bg-(--lake-online)"
					/>
				)}
			</span>
			<span className="min-w-0 flex-1 leading-snug">
				<span className="flex items-center gap-1.5 font-semibold">
					<span className="truncate">{user.display_name || user.username}</span>
					{user.is_bot && <BotTag />}
					<UserSiteBadges user={user} />
				</span>
				<span className="block truncate text-[13px] tabular-nums text-muted-foreground">
					{memberStatus(member, online, silenced)}
				</span>
			</span>
			{card.conversation.kind === "room" && <RoleTag role={member.role} />}
		</>
	);
	if (self) return <div className={ROW}>{body}</div>;
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button type="button" className={ROW}>
					{body}
					<MoreHorizontal
						aria-hidden="true"
						className="size-5 shrink-0 text-muted-foreground"
					/>
				</button>
			</PopoverTrigger>
			<LakePopover
				align="end"
				aria-label={user.display_name || user.username}
				className="w-72.5 overflow-hidden"
			>
				<MemberCard {...card} onClose={() => setOpen(false)} />
			</LakePopover>
		</Popover>
	);
}

function ActionRow({
	ref,
	icon,
	children,
	onClick,
}: {
	ref?: Ref<HTMLButtonElement>;
	icon: ReactNode;
	children: string;
	onClick: () => void;
}) {
	return (
		<button ref={ref} type="button" className={cn(ROW, "font-semibold")} onClick={onClick}>
			<span
				aria-hidden="true"
				className="grid size-10 shrink-0 place-items-center rounded-full bg-selected text-primary *:size-5"
			>
				{icon}
			</span>
			{children}
		</button>
	);
}

const LEAVING = {
	room: ["离开这个群", "以后要有人拉你才能再进来。"],
	channel: ["离开频道", "想回来时在公开频道里再点加入。"],
	direct: ["不再显示这个私聊", "对方那边的消息还在。"],
} as const;

function LeaveRow({
	id,
	kind,
	owner,
	onLeft,
}: {
	id: string;
	kind: keyof typeof LEAVING;
	/** 自己是房主，走之前说明房主给谁。 */
	owner: boolean;
	onLeft: () => void;
}) {
	const [asking, setAsking] = useState(false);
	const leave = useLeaveChatConversation();
	const [label, consequence] = LEAVING[kind];
	const detail = owner ? `房主会交给最早进来的人。${consequence}` : consequence;
	return (
		<Popover open={asking} onOpenChange={setAsking}>
			<PopoverTrigger asChild>
				<button type="button" className={cn(ROW, "font-medium text-(--destructive-text)")}>
					<span aria-hidden="true" className="grid size-10 shrink-0 place-items-center">
						<LogOut className="size-5" />
					</span>
					{label}
				</button>
			</PopoverTrigger>
			<LakePopover side="top" align="start" aria-label={label} className="w-72.5">
				<div className="p-2.5">
					<b className="font-semibold">{label}？</b>
					<p className="pt-0.5 pb-3 text-[13px]/normal text-muted-foreground">{detail}</p>
					<div className="flex justify-end gap-2">
						<WaterButton size="sm" variant="soft" onClick={() => setAsking(false)}>
							先不了
						</WaterButton>
						<WaterButton
							size="sm"
							variant="danger"
							loading={leave.isPending}
							onClick={() =>
								leave.mutate(id, {
									onSuccess: onLeft,
									onError: (error) =>
										toast.error("没离开成", { description: error.message }),
								})
							}
						>
							离开
						</WaterButton>
					</div>
				</div>
			</LakePopover>
		</Popover>
	);
}

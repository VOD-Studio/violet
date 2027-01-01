import { Pond } from "@shared/ui/pond";
import { SpringHeight } from "@shared/ui/spring-height";
import { useMutation } from "@tanstack/react-query";
import { WaterButton, WaterInput, WaterSegments } from "@violet/ui";
import { cn } from "cn";
import {
	AtSign,
	ChevronLeft,
	Crown,
	Hand,
	type LucideIcon,
	MessageCircle,
	Shield,
	ShieldOff,
	UserMinus,
	Volume2,
	VolumeX,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { submitFederationAction } from "../../api/federation";
import {
	useInviteChatMember,
	useRemoveChatMember,
	useSetMemberRole,
	useSetMemberSilenced,
} from "../../api/queries";
import { useTransferOwner, useUnbanMember } from "../../api/room-management";
import { doingOf, useActiveReplies } from "../../hooks/use-active-replies";
import { useOpenDirect } from "../../hooks/use-open-direct";
import type { MemberRights } from "../../lib/member-rights";
import type { ChatConversation, ChatMember, ChatUser } from "../../model/types";
import { BotTag } from "../BotTag";
import { ChatAvatar } from "../ChatAvatar";
import { PickMark } from "../gather/PersonRow";
import { isMemberSilenced, UserSiteBadges } from "../UserSiteBadges";

/** 名字后面的房主、房管标记，普通成员没有。 */
export function RoleTag({ role }: { role: ChatMember["role"] }) {
	if (role === "member") return null;
	return (
		<span className="shrink-0 rounded-full bg-selected px-1.75 text-xs/4.5 font-medium text-muted-foreground">
			{role === "owner" ? "房主" : "房管"}
		</span>
	);
}

function remaining(until: string | null | undefined, now = Date.now()) {
	const left = until ? Date.parse(until) - now : Number.NaN;
	if (Number.isNaN(left)) return "直到解除";
	const minutes = Math.max(1, Math.ceil(left / 60_000));
	if (minutes < 60) return `还剩 ${minutes} 分钟`;
	const hours = Math.round(minutes / 60);
	return hours < 24 ? `还剩 ${hours} 小时` : `还剩 ${Math.round(hours / 24)} 天`;
}

/** 名字下面那句：禁言最要紧，其次是跨站地址、灵伴的介绍和在不在线。 */
export function memberStatus(member: ChatMember, online: boolean, silenced: boolean) {
	if (silenced) return `禁言中，${remaining(member.silenced_until)}`;
	const { user } = member;
	if (user.federation_id) return user.federation_id;
	if (user.is_bot) return member.description || "一直都在";
	return online ? "在线" : "离线";
}

export interface MemberCardProps {
	conversation: ChatConversation;
	member: ChatMember;
	online: boolean;
	rights: MemberRights;
	onOpenConversation?: (id: string) => void;
	onMention?: (user: ChatUser) => void;
	onClose: () => void;
}

type Page = "main" | "silence" | "remove" | "transfer";

/** 成员卡：看资料、禁言、移出、转让都在同一张卡里换内容，不再套一层弹窗。 */
export function MemberCard(props: MemberCardProps) {
	const [page, setPage] = useState<Page>("main");
	const back = () => setPage("main");
	return (
		<SpringHeight>
			<div key={page} className="animate-in duration-200 fade-in motion-reduce:animate-none">
				{page === "main" ? (
					<MainPage {...props} onPage={setPage} />
				) : page === "silence" ? (
					<SilencePage {...props} onBack={back} />
				) : page === "transfer" ? (
					<TransferPage {...props} onBack={back} />
				) : (
					<RemovePage {...props} onBack={back} />
				)}
			</div>
		</SpringHeight>
	);
}

function nameOf({ user }: ChatMember) {
	return user.display_name || user.username;
}

function MainPage({
	conversation,
	member,
	online,
	rights,
	onOpenConversation,
	onMention,
	onClose,
	onPage,
}: MemberCardProps & { onPage: (page: Page) => void }) {
	const { user } = member;
	const working = useActiveReplies(conversation)
		.filter(({ sender }) => sender.id === user.id)
		.at(-1);
	const doing = working && doingOf(working);
	const silence = useSetMemberSilenced();
	const setRole = useSetMemberRole();
	const silenced = !rights.speaking && isMemberSilenced(member);
	const direct = useOpenDirect((id) => {
		onClose();
		onOpenConversation?.(id);
	});
	const pat = useMutation({
		mutationFn: () =>
			submitFederationAction(
				conversation.id,
				{ kind: "pat", target_id: user.id },
				crypto.randomUUID(),
			),
		onSuccess: onClose,
		onError: (error) => toast.error("没拍到", { description: error.message }),
	});
	const canMessage =
		onOpenConversation &&
		conversation.kind !== "direct" &&
		(!user.federation_id || conversation.federation?.federated);

	return (
		<>
			<div className="grid justify-items-center gap-0.5 px-2.5 pt-3.5 pb-3 text-center">
				<span className={cn(silenced && "opacity-60 grayscale-85")}>
					{user.is_bot ? (
						<Pond size={72}>
							<ChatAvatar user={user} linked={false} className="size-18 text-2xl" />
						</Pond>
					) : (
						<ChatAvatar user={user} linked={false} className="size-18 text-2xl" />
					)}
				</span>
				<b className="mt-2 flex max-w-full flex-wrap items-center justify-center gap-1.75 text-lg font-bold wrap-anywhere">
					{nameOf(member)}
					{user.is_bot && <BotTag />}
					{conversation.kind === "room" && <RoleTag role={member.role} />}
					<UserSiteBadges user={user} />
				</b>
				<span className="max-w-full text-[13px] wrap-anywhere tabular-nums text-muted-foreground">
					{doing && !silenced ? (
						<>
							<span className="font-medium text-foreground">{doing.label}</span>{" "}
							{doing.text}
						</>
					) : (
						memberStatus(member, online, silenced)
					)}
					{silenced && member.silenced_reason && (
						<span className="block">原因：{member.silenced_reason}</span>
					)}
				</span>
			</div>
			{user.is_bot && member.invited_by && conversation.kind !== "direct" && (
				<p className="mx-2.5 pb-3 text-center text-[13px] text-muted-foreground">
					{member.invited_by.display_name || member.invited_by.username} 请进来的
				</p>
			)}
			{canMessage && (
				<CardItem
					icon={MessageCircle}
					disabled={direct.isPending}
					onClick={() => direct.mutate(user)}
				>
					发私信
				</CardItem>
			)}
			{onMention && conversation.kind !== "direct" && (
				<CardItem
					icon={AtSign}
					onClick={() => {
						onClose();
						onMention(user);
					}}
				>
					在这里 @ TA
				</CardItem>
			)}
			{rights.pat && (
				<CardItem icon={Hand} disabled={pat.isPending} onClick={() => pat.mutate()}>
					拍一拍
				</CardItem>
			)}
			{(rights.silence || rights.changeRole || rights.remove) && (
				<span aria-hidden="true" className="block h-2" />
			)}
			{rights.silence &&
				(silenced ? (
					<CardItem
						icon={Volume2}
						disabled={silence.isPending}
						onClick={() =>
							silence.mutate(
								{ id: conversation.id, userId: user.id, silenced: false },
								{ onSuccess: onClose },
							)
						}
					>
						解除禁言
					</CardItem>
				) : (
					<CardItem icon={VolumeX} onClick={() => onPage("silence")}>
						禁言
					</CardItem>
				))}
			{rights.changeRole && (
				<CardItem
					icon={member.role === "admin" ? ShieldOff : Shield}
					disabled={setRole.isPending}
					onClick={() =>
						setRole.mutate(
							{
								id: conversation.id,
								userId: user.id,
								role: member.role === "admin" ? "member" : "admin",
							},
							{ onSuccess: onClose },
						)
					}
				>
					{member.role === "admin" ? "取消房管" : "设为房管"}
				</CardItem>
			)}
			{rights.transfer && (
				<CardItem icon={Crown} onClick={() => onPage("transfer")}>
					把房主转给 TA
				</CardItem>
			)}
			{rights.remove && (
				<CardItem icon={UserMinus} danger onClick={() => onPage("remove")}>
					移出房间
				</CardItem>
			)}
		</>
	);
}

interface CardItemProps {
	icon: LucideIcon;
	danger?: boolean;
	disabled?: boolean;
	children: ReactNode;
	onClick: () => void;
}

function CardItem({ icon: Icon, danger = false, disabled, children, onClick }: CardItemProps) {
	return (
		<button
			type="button"
			data-danger={danger || undefined}
			className="v-water-menu__item"
			disabled={disabled}
			onClick={onClick}
		>
			<Icon aria-hidden="true" className="size-5" />
			{children}
		</button>
	);
}

function CardHead({ title, onBack }: { title: string; onBack: () => void }) {
	const ref = useRef<HTMLButtonElement>(null);
	useEffect(() => ref.current?.focus({ preventScroll: true }), []);
	return (
		<div className="flex h-11.5 items-center gap-0.5">
			<WaterButton ref={ref} iconOnly variant="ghost" aria-label="返回" onClick={onBack}>
				<ChevronLeft className="size-6" />
			</WaterButton>
			<b className="truncate font-semibold">{title}</b>
		</div>
	);
}

/** 秒数；0 是一直禁言到手动解除。 */
const DURATIONS = [
	{ value: "600", label: "10 分钟" },
	{ value: "3600", label: "1 小时" },
	{ value: "86400", label: "1 天" },
	{ value: "0", label: "永久" },
] as const;
const REASONS = ["刷屏", "广告", "吵架"];

function releaseHint(seconds: number, now = Date.now()) {
	if (!seconds) return "要手动解除。";
	const at = new Date(now + seconds * 1000);
	const clock = at.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
	const tomorrow = at.toDateString() !== new Date(now).toDateString();
	return `${tomorrow ? "明天 " : ""}${clock} 自动解除。`;
}

function SilencePage({
	conversation,
	member,
	onBack,
	onClose,
}: MemberCardProps & { onBack: () => void }) {
	const [duration, setDuration] = useState<(typeof DURATIONS)[number]["value"]>("600");
	const [reason, setReason] = useState("");
	const silence = useSetMemberSilenced();
	const name = nameOf(member);
	return (
		<>
			<CardHead title={`禁言 ${name}`} onBack={onBack} />
			<WaterSegments
				className="mx-1.5 mb-2.5"
				label="禁言多久"
				segments={DURATIONS}
				value={duration}
				onValueChange={setDuration}
			/>
			<div className="flex gap-1.5 px-1.5">
				{REASONS.map((text) => (
					<button
						key={text}
						type="button"
						aria-pressed={reason === text}
						className="h-8.5 rounded-full bg-secondary px-3.5 text-sm focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-selected aria-pressed:font-semibold"
						onClick={() => setReason((old) => (old === text ? "" : text))}
					>
						{text}
					</button>
				))}
			</div>
			<WaterInput
				className="mx-1.5 my-2 w-[calc(100%-0.75rem)]"
				aria-label="禁言原因"
				maxLength={200}
				placeholder="原因，可以不填"
				value={reason}
				onChange={(event) => setReason(event.target.value)}
			/>
			<p className="px-2.5 pt-0.5 pb-3 text-[13px]/normal text-muted-foreground">
				{releaseHint(Number(duration))}房间里会出现一行说明，{name} 也看得到原因。
			</p>
			<WaterButton
				className="mx-1.5 mb-1.5 w-[calc(100%-0.75rem)]"
				loading={silence.isPending}
				onClick={() =>
					silence.mutate(
						{
							id: conversation.id,
							userId: member.user.id,
							silenced: true,
							duration_seconds: Number(duration) || null,
							reason: reason.trim() || undefined,
						},
						{ onSuccess: onClose },
					)
				}
			>
				禁言
			</WaterButton>
		</>
	);
}

function RemovePage({
	conversation,
	member,
	rights,
	onBack,
	onClose,
}: MemberCardProps & { onBack: () => void }) {
	const [clearing, setClearing] = useState(false);
	const [banning, setBanning] = useState(false);
	const remove = useRemoveChatMember();
	const unban = useUnbanMember(conversation.id);
	const invite = useInviteChatMember();
	const name = nameOf(member);
	const userId = member.user.id;
	const bringBack = async () => {
		try {
			if (banning) await unban.mutateAsync(userId);
			await invite.mutateAsync({ id: conversation.id, userId });
			toast.success(`${name} 回来了`);
		} catch (error) {
			toast.error("没请回来", {
				description: error instanceof Error ? error.message : undefined,
			});
		}
	};
	return (
		<>
			<CardHead title={`移出 ${name}？`} onBack={onBack} />
			<p className="px-2.5 pt-0.5 pb-3 text-[13px]/normal text-muted-foreground">
				{member.user.is_bot
					? "移出以后它收不到这里的消息，想让它回来可以再邀请。"
					: "TA 会看到自己被移出，之前的消息还能翻，新消息收不到。"}
			</p>
			{rights.ban && (
				<div className="grid pb-3">
					<Check checked={clearing} onChange={setClearing}>
						删掉 TA 在这里的消息
					</Check>
					<Check checked={banning} onChange={setBanning}>
						以后不能再加入
					</Check>
				</div>
			)}
			<WaterButton
				className="mx-1.5 mb-1.5 w-[calc(100%-0.75rem)]"
				variant="danger"
				loading={remove.isPending}
				onClick={() =>
					remove.mutate(
						{
							id: conversation.id,
							userId,
							...(clearing ? { clear_messages: true } : {}),
							...(banning ? { ban: true } : {}),
						},
						{
							onSuccess: () => {
								onClose();
								toast.success(`${name} 已经不在房间里了`, {
									action: { label: "请回来", onClick: () => void bringBack() },
								});
							},
							onError: (error) =>
								toast.error("没移出去", { description: error.message }),
						},
					)
				}
			>
				移出房间
			</WaterButton>
		</>
	);
}

function Check({
	checked,
	children,
	onChange,
}: {
	checked: boolean;
	children: string;
	onChange: (checked: boolean) => void;
}) {
	return (
		<label className="flex h-10.5 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-[15px] has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring">
			<input
				type="checkbox"
				className="sr-only"
				checked={checked}
				onChange={(event) => onChange(event.target.checked)}
			/>
			<PickMark checked={checked} className={cn(!checked && "bg-muted-foreground/35")} />
			{children}
		</label>
	);
}

function TransferPage({
	conversation,
	member,
	onBack,
	onClose,
}: MemberCardProps & { onBack: () => void }) {
	const transfer = useTransferOwner(conversation.id);
	const name = nameOf(member);
	return (
		<>
			<CardHead title={`把房主转给 ${name}？`} onBack={onBack} />
			<p className="px-2.5 pt-0.5 pb-3 text-[13px]/normal text-muted-foreground">
				转出去以后你会变成房管，只有 {name} 能再转回来。
			</p>
			<WaterButton
				className="mx-1.5 mb-1.5 w-[calc(100%-0.75rem)]"
				variant="danger"
				loading={transfer.isPending}
				onClick={() => transfer.mutate(member.user.id, { onSuccess: onClose })}
			>
				转给 {name}
			</WaterButton>
		</>
	);
}

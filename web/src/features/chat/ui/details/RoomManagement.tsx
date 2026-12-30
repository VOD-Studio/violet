import { formatDateTime, formatTime } from "@shared/lib/date";
import { SwitchRow } from "@shared/ui/switch-row";
import { WaterButton, WaterSegments } from "@violet/ui";
import type { ReactNode } from "react";
import { useSetMemberSilenced } from "../../api/queries";
import {
	useDecideJoin,
	useResolveReports,
	useRoomManagement,
	useSetRoomRules,
	useUnbanMember,
} from "../../api/room-management";
import { messagePreview } from "../../lib/conversation";
import { memberRights } from "../../lib/member-rights";
import { describeRoomLog, SLOW_MODES } from "../../lib/room-log";
import type { ChatConversation, ChatMember, ChatUser, MessageReport } from "../../model/types";
import { ChatAvatar } from "../ChatAvatar";
import { RoomSettings } from "./RoomSettings";

const HEADING = "mt-4.5 mb-0.5 text-sm font-semibold text-muted-foreground";
/** 举报里禁言对方的时长，秒。 */
const REPORT_SILENCE = 3600;

export interface RoomManagementProps {
	conversation: ChatConversation;
	currentUserID: string;
	members: readonly ChatMember[];
	canManageChannel: boolean;
	/** 自己是群主，能改名字和跨站。 */
	owner: boolean;
}

/** 管理页：说话的规则、等同意的人、举报、名单和做过的事。 */
export function RoomManagement({
	conversation,
	currentUserID,
	members,
	canManageChannel,
	owner,
}: RoomManagementProps) {
	const { data } = useRoomManagement(conversation.id);
	const room = conversation.kind === "room";
	const local = !conversation.federation?.federated;
	return (
		<>
			{room ? (
				local && <Rules conversation={conversation} />
			) : (
				<Quiet>频道的名字、简介和归档在站长后台里改。</Quiet>
			)}
			{data && data.join_requests.length > 0 && (
				<JoinRequests id={conversation.id} requests={data.join_requests} />
			)}
			<h4 className={HEADING}>举报</h4>
			{data?.reports.length ? (
				data.reports.map((report) => (
					<Report
						key={report.message.id}
						report={report}
						conversation={conversation}
						currentUserID={currentUserID}
						members={members}
						canManageChannel={canManageChannel}
					/>
				))
			) : (
				<Quiet>{data ? "没有要处理的" : "正在看"}</Quiet>
			)}
			{room && (
				<>
					<h4 className={HEADING}>不能再进来的人</h4>
					{data?.banned.length ? (
						<Banned id={conversation.id} users={data.banned} />
					) : (
						<Quiet>{data ? "没有" : "正在看"}</Quiet>
					)}
				</>
			)}
			{room && owner && <RoomSettings key={conversation.title} conversation={conversation} />}
			<h4 className={HEADING}>做过的事</h4>
			{data?.logs.length ? (
				<ol className="grid gap-1.5 py-1 text-sm/normal">
					{data.logs.map((log) => (
						<li key={log.id} className="flex gap-2.5">
							<time
								dateTime={log.created_at}
								className="shrink-0 tabular-nums text-muted-foreground"
							>
								{logTime(log.created_at)}
							</time>
							<span className="min-w-0 wrap-anywhere">
								{describeRoomLog(log, currentUserID)}
							</span>
						</li>
					))}
				</ol>
			) : (
				<Quiet>{data ? "还没有记录" : "正在看"}</Quiet>
			)}
		</>
	);
}

function logTime(at: string) {
	const today = new Date(at).toDateString() === new Date().toDateString();
	return today ? formatTime(at) : formatDateTime(at, "short-minute");
}

function Quiet({ children }: { children: ReactNode }) {
	return <p className="py-1.5 text-[13px]/normal text-muted-foreground">{children}</p>;
}

function Rules({ conversation }: { conversation: ChatConversation }) {
	const rules = useSetRoomRules(conversation.id);
	return (
		<>
			<SwitchRow
				title="只让房主和房管说话"
				detail="开会、讲课的时候用"
				checked={conversation.only_admins_speak ?? false}
				onCheckedChange={(on) => rules.mutate({ only_admins_speak: on })}
			/>
			<div className="grid gap-2 py-2">
				<span className="font-medium">
					慢速模式
					<span className="block text-[13px]/snug font-normal text-muted-foreground">
						每个人隔一会儿才能再发一条
					</span>
				</span>
				<WaterSegments
					label="慢速模式"
					segments={SLOW_MODES}
					value={`${conversation.slow_mode_seconds ?? 0}` as "0"}
					onValueChange={(value) => rules.mutate({ slow_mode_seconds: Number(value) })}
				/>
			</div>
			<SwitchRow
				title="进来要先同意"
				checked={conversation.join_approval ?? false}
				onCheckedChange={(on) => rules.mutate({ join_approval: on })}
			/>
		</>
	);
}

function PersonRow({
	user,
	detail,
	children,
}: {
	user: ChatUser;
	detail?: string;
	children: ReactNode;
}) {
	return (
		<li className="flex min-h-14.5 items-center gap-2">
			<ChatAvatar user={user} linked={false} className="me-1 size-10" />
			<span className="min-w-0 flex-1 leading-snug">
				<b className="block truncate font-semibold">{nameOf(user)}</b>
				{detail && (
					<span className="block truncate text-[13px] text-muted-foreground">
						{detail}
					</span>
				)}
			</span>
			{children}
		</li>
	);
}

const nameOf = (user: ChatUser) => user.display_name || user.username;

function JoinRequests({
	id,
	requests,
}: {
	id: string;
	requests: readonly { user: ChatUser; invited_by: ChatUser }[];
}) {
	const decide = useDecideJoin(id);
	return (
		<ul aria-label="等同意的人">
			{requests.map(({ user, invited_by }) => (
				<PersonRow
					key={user.id}
					user={user}
					detail={
						user.id === invited_by.id ? undefined : `${nameOf(invited_by)} 想拉 TA 进来`
					}
				>
					<WaterButton
						size="sm"
						variant="soft"
						aria-label={`不让 ${nameOf(user)} 进来`}
						disabled={decide.isPending}
						onClick={() => decide.mutate({ userId: user.id, accept: false })}
					>
						不了
					</WaterButton>
					<WaterButton
						size="sm"
						aria-label={`同意 ${nameOf(user)} 进来`}
						disabled={decide.isPending}
						onClick={() => decide.mutate({ userId: user.id, accept: true })}
					>
						同意
					</WaterButton>
				</PersonRow>
			))}
		</ul>
	);
}

function Banned({ id, users }: { id: string; users: readonly ChatUser[] }) {
	const unban = useUnbanMember(id);
	return (
		<ul aria-label="不能再进来的人">
			{users.map((user) => (
				<PersonRow key={user.id} user={user}>
					<WaterButton
						size="sm"
						variant="soft"
						aria-label={`放行 ${nameOf(user)}`}
						disabled={unban.isPending}
						onClick={() => unban.mutate(user.id)}
					>
						放行
					</WaterButton>
				</PersonRow>
			))}
		</ul>
	);
}

interface ReportProps {
	report: MessageReport;
	conversation: ChatConversation;
	currentUserID: string;
	members: readonly ChatMember[];
	canManageChannel: boolean;
}

function Report({
	report: { message, reasons },
	conversation,
	currentUserID,
	members,
	canManageChannel,
}: ReportProps) {
	const resolve = useResolveReports(conversation.id);
	const silence = useSetMemberSilenced();
	const { sender } = message;
	const me = members.find(({ user }) => user.id === currentUserID);
	const target = members.find(({ user }) => user.id === sender.id);
	const canSilence =
		target && memberRights({ conversation, me, canManageChannel }, target).silence;
	const busy = resolve.isPending || silence.isPending;
	return (
		<div className="my-1.5 rounded-2xl bg-secondary px-3.5 py-2.5">
			<b className="line-clamp-3 font-semibold wrap-anywhere">
				{nameOf(sender)}：{messagePreview(message)}
			</b>
			{reasons.map(({ user, reason }) => (
				<p key={user.id} className="text-[13px]/normal wrap-anywhere text-muted-foreground">
					{user.id === currentUserID ? "你" : `${nameOf(user)} `}说是「{reason}」
				</p>
			))}
			<div className="flex gap-2 pt-2">
				<WaterButton
					size="sm"
					variant="soft"
					disabled={busy}
					onClick={() => resolve.mutate(message.id)}
				>
					没问题
				</WaterButton>
				{canSilence && (
					<WaterButton
						size="sm"
						variant="soft"
						disabled={busy}
						onClick={() =>
							silence.mutate(
								{
									id: conversation.id,
									userId: sender.id,
									silenced: true,
									duration_seconds: REPORT_SILENCE,
									reason: reasons[0]?.reason,
								},
								{ onSuccess: () => resolve.mutate(message.id) },
							)
						}
					>
						禁言 TA 1 小时
					</WaterButton>
				)}
			</div>
		</div>
	);
}

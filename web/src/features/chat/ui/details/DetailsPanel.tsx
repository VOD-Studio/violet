import { SwitchRow } from "@shared/ui/switch-row";
import { Avatar, ScrollArea, WaterSegments } from "@violet/ui";
import { Bell, Hash } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useRef, useState } from "react";
import { useChatConversations, useSetChatMuted } from "../../api/queries";
import { useRecentPeople } from "../../hooks/use-recent-people";
import { conversationLabel, conversationTargetUser } from "../../lib/conversation";
import { ownRights } from "../../lib/member-rights";
import type { ChatConversation, ChatMember, ChatMessage, ChatUser } from "../../model/types";
import { ChatAvatar } from "../ChatAvatar";
import type { ChatMediaLightboxesHandle } from "../ChatMediaLightboxes";
import { GatherPanel } from "../gather/GatherPanel";
import { RoomAvatar } from "../RoomAvatar";
import { SidePanel } from "../SidePanel";
import { MemberList } from "./MemberList";
import { RoomSettings } from "./RoomSettings";
import { SharedFiles } from "./SharedFiles";
import { SharedMedia } from "./SharedMedia";

/** 图片和文件从对话里已经取到的消息中找，更早的由调用方加载。 */
export interface SharedHistory {
	messages: readonly ChatMessage[];
	hasOlder: boolean;
	loading: boolean;
	onLoadOlder: () => void;
}

export interface DetailsPanelProps {
	conversation: ChatConversation;
	currentUserID: string;
	members: readonly ChatMember[];
	history: SharedHistory;
	/** 持有 chat:manage，可以在频道里禁言。 */
	canManageChannel?: boolean;
	onClose: () => void;
	onOpenConversation?: (id: string) => void;
	/** 在输入框里 @ 这个人；现在不能说话时不给。 */
	onMention?: (user: ChatUser) => void;
	onImages: ChatMediaLightboxesHandle["openImages"];
	onVideo: ChatMediaLightboxesHandle["openVideo"];
}

type Tab = "people" | "media" | "files" | "manage";

/** 会话资料：右边滑进来的一栏，看成员、图片和文件，群主在这里管群。放进 `AnimatePresence`。 */
export function DetailsPanel({
	conversation,
	currentUserID,
	members,
	history,
	canManageChannel = false,
	onClose,
	onOpenConversation,
	onMention,
	onImages,
	onVideo,
}: DetailsPanelProps) {
	const [tab, setTab] = useState<Tab>("people");
	const [inviting, setInviting] = useState(false);
	const inviteRef = useRef<HTMLButtonElement>(null);
	const mute = useSetChatMuted();
	const recent = useRecentPeople(useChatConversations().data?.data ?? [], currentUserID);
	const me = members.find(({ user }) => user.id === currentUserID);
	const { archived, writable, owner } = ownRights({ conversation, me });
	const room = conversation.kind === "room";
	const { federation } = conversation;
	const segments: { value: Tab; label: string }[] = [
		{ value: "people", label: "成员" },
		{ value: "media", label: "图片" },
		{ value: "files", label: "文件" },
	];
	if (room && owner) segments.push({ value: "manage", label: "管理" });
	// 群主让出去或群归档以后管理页就没有了
	const shown = segments.some(({ value }) => value === tab) ? tab : "people";

	return (
		<SidePanel title="资料" onClose={onClose}>
			<ScrollArea
				aria-label="会话资料"
				className="min-h-0 flex-1 [--v-scroll-area-padding:0_1.25rem_max(1.25rem,env(safe-area-inset-bottom))] [--v-scroll-area-surface:var(--card)]"
			>
				<div className="grid justify-items-center pt-1 pb-4 text-center">
					<DetailsAvatar
						conversation={conversation}
						currentUserID={currentUserID}
						members={members}
					/>
					<h3 className="mt-2.5 max-w-full text-xl font-bold wrap-anywhere">
						{conversationLabel(conversation, currentUserID)}
					</h3>
					<p className="text-sm wrap-anywhere text-muted-foreground">
						{describe(conversation, members.length)}
					</p>
				</div>
				<SwitchRow
					icon={<Bell aria-hidden="true" className="size-5" />}
					title="消息通知"
					checked={!me?.is_muted}
					disabled={!me || mute.isPending}
					onCheckedChange={(on) => mute.mutate({ id: conversation.id, muted: !on })}
				/>
				<WaterSegments
					className="mt-1 mb-2"
					label="资料分类"
					segments={segments}
					value={shown}
					onValueChange={setTab}
				/>
				<div
					key={shown}
					className="animate-in duration-200 fade-in motion-reduce:animate-none"
				>
					{shown === "people" ? (
						<MemberList
							conversation={conversation}
							currentUserID={currentUserID}
							members={members}
							canManageChannel={canManageChannel}
							inviteRef={inviteRef}
							onInvite={room && me && !archived ? () => setInviting(true) : undefined}
							onOpenConversation={onOpenConversation}
							onMention={onMention}
							onLeft={onClose}
						/>
					) : shown === "media" ? (
						<SharedMedia history={history} onImages={onImages} onVideo={onVideo} />
					) : shown === "files" ? (
						<SharedFiles history={history} />
					) : (
						<RoomSettings key={conversation.title} conversation={conversation} />
					)}
				</div>
			</ScrollArea>
			<AnimatePresence>
				{inviting && (
					<GatherPanel
						recent={recent}
						room={{
							id: conversation.id,
							title: conversationLabel(conversation, currentUserID),
							memberIDs: new Set(members.map(({ user }) => user.id)),
							canInviteRemote:
								owner &&
								writable &&
								federation?.federated === true &&
								federation.role === "owner",
						}}
						className="md:rounded-l-[30px]"
						origin={(host) => {
							const box = host.getBoundingClientRect();
							const button = inviteRef.current?.getBoundingClientRect();
							if (!button) return { x: box.width / 2, y: box.height };
							return {
								x: button.left + 20 - box.left,
								y: button.top + button.height / 2 - box.top,
							};
						}}
						onClose={() => {
							setInviting(false);
							inviteRef.current?.focus({ preventScroll: true });
						}}
					/>
				)}
			</AnimatePresence>
		</SidePanel>
	);
}

function describe({ kind, federation }: ChatConversation, count: number) {
	if (kind === "channel") return "谁都能来聊两句的地方";
	if (kind === "direct") return "一对一私聊";
	const people = `${count} 位成员`;
	if (federation?.read_only) return `${people}，跨站已经断开`;
	if (!federation?.federated) return people;
	return federation.role === "mirror" && federation.owner_domain
		? `${people}，群在 ${federation.owner_domain}`
		: `${people}，连着别的站点`;
}

function DetailsAvatar({
	conversation,
	currentUserID,
	members,
}: Pick<DetailsPanelProps, "conversation" | "currentUserID" | "members">) {
	if (conversation.kind === "channel") {
		return <Avatar size={64} className="size-21" icon={<Hash className="size-10" />} alt="" />;
	}
	if (conversation.kind === "room") return <RoomAvatar members={members} size={84} />;
	return (
		<ChatAvatar
			user={conversationTargetUser(conversation, currentUserID)}
			className="size-21 text-3xl"
			linked={false}
		/>
	);
}

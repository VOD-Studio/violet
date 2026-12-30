import type { ChatConversation, ChatMember } from "../model/types";

export interface MemberRights {
	/** 会话还能改动：没归档，也不是别的站点的群。 */
	writable: boolean;
	/** 自己是群主，能改群名、跨站和灵伴发言。 */
	owner: boolean;
	silence: boolean;
	changeRole: boolean;
	remove: boolean;
	/** 移出时能一并删消息、不再让他加入，只对本站的人。 */
	ban: boolean;
	/** 能把房主转给他：本站的房管。 */
	transfer: boolean;
	/** 用开关决定灵伴在不在这里说话，只对本站的灵伴。 */
	speaking: boolean;
	pat: boolean;
}

export interface MemberRightsInput {
	conversation: ChatConversation;
	me: ChatMember | undefined;
	/** 持有 chat:manage，可以在频道里禁言。 */
	canManageChannel: boolean;
}

/** 自己在这个会话里的身份，和具体对谁无关。 */
export function ownRights({ conversation, me }: Omit<MemberRightsInput, "canManageChannel">) {
	const { federation } = conversation;
	const archived = Boolean(
		conversation.archived_at || federation?.read_only || conversation.removed,
	);
	const writable = !archived && !(federation?.federated && federation.role === "mirror");
	return {
		archived,
		writable,
		owner: me?.role === "owner" && writable,
		/** 能打开管理页：房主和房管。 */
		manager: (me?.role === "owner" || me?.role === "admin") && writable,
	};
}

/**
 * 自己能对这个人做什么。群主能管所有人；房管管不了群主和别的房管；频道由管理员禁言，不能移人。
 *
 * @remarks 只决定界面上出现哪些动作，服务端会再查一遍。
 */
export function memberRights(input: MemberRightsInput, target: ChatMember): MemberRights {
	const { conversation, me, canManageChannel } = input;
	const { archived, writable, owner } = ownRights(input);
	const room = conversation.kind === "room";
	const other = target.user.id !== me?.user.id && target.role !== "owner";
	const manages = other && (owner || (me?.role === "admin" && target.role === "member"));
	const speaking = owner && room && Boolean(target.user.is_bot) && !target.user.federation_id;
	return {
		writable,
		owner,
		speaking,
		silence:
			writable &&
			!speaking &&
			(room
				? manages
				: conversation.kind === "channel" && other && (owner || canManageChannel)),
		changeRole: room && owner && other && !target.user.is_bot,
		remove: room && writable && manages,
		ban: room && writable && manages && !target.user.is_bot && !target.user.federation_id,
		transfer:
			room &&
			owner &&
			target.role === "admin" &&
			!target.user.federation_id &&
			!conversation.federation?.federated,
		pat:
			room &&
			!archived &&
			Boolean(conversation.federation?.federated && me?.can_speak) &&
			!target.user.is_bot &&
			target.user.id !== me?.user.id,
	};
}

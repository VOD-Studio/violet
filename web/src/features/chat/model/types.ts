import type { CommentEmoteRef } from "@entities/comment/model/types";
import type { AggregatedReaction } from "@entities/reaction/model/types";
import type { CardPerson, CardState } from "@violetjs/kizuna";
import type { WatchQuality } from "../lib/video-quality";

/** 会话里的一条置顶消息。 */
export interface MessagePin {
	message: ChatMessage;
	/** 置顶的人；账号注销后省略。 */
	pinned_by?: ChatUser;
	pinned_at: string;
}

/** 私聊、私有房间、公开频道与只有自己的收藏；频道无需邀请即可加入。 */
export type ConversationKind = "direct" | "room" | "channel" | "saved";
export type MessageType =
	| "text"
	| "image"
	| "video"
	| "voice"
	| "file"
	| "system"
	| "tweet_share"
	| "music_share";
export type MemberRole = "owner" | "admin" | "member";

/** 站点身份徽标色调提示，与 kizuna 协议保持一致。 */
export type SiteBadgeTone = "neutral" | "accent" | "warning" | "danger";

/** 用户在其所属站点上的展示身份标签（仅作展示，不作为权限依据）。 */
export interface SiteBadge {
	label: string;
	tone?: SiteBadgeTone;
}

export interface ChatUser {
	id: string;
	username: string;
	display_name: string;
	avatar_url: string;
	is_bot?: boolean;
	/** 站长（root 账号），成员列表中标出。 */
	is_site_owner?: boolean;
	federation_id?: string;
	/** 用户在所属站点上的展示身份徽标（支持跨站自定义角色名）。 */
	site_badges?: SiteBadge[];
}

/** 工具找到的网页或内容，来自外部，不可信。 */
export interface BotSource {
	title: string;
	/** 只会是 http 或 https 地址。 */
	url: string;
}

/** 一步里分给几个帮手同时去做的一件事。 */
export interface BotStepTask {
	/** 交代的事情。 */
	title: string;
	status: "running" | "completed" | "failed";
	/** 正在用的功能和对象，在思考或已经结束时没有。 */
	note?: string;
	/** 毫秒。 */
	duration_ms?: number;
}

/** 计划里的一项，省略 status 表示还没开始。 */
export interface BotPlanItem {
	title: string;
	status?: BotStepTask["status"];
}

/** 一步里改动的一个文件。 */
export interface BotFileChange {
	path: string;
	added: number;
	removed: number;
	/** 每行以 +、- 或空格开头。 */
	diff?: string;
}

/** 反问时可以直接选的一个答案，选中后作为普通消息发出。 */
export interface BotChoice {
	title: string;
	detail?: string;
}

/** 要提出要求的人同意才会做的一件事。 */
export interface BotApproval {
	id: string;
	title: string;
	/** 会碰到什么、有什么影响。 */
	detail?: string;
	/** 将要执行的命令。 */
	command?: string;
	expires_at: string;
	/** 由谁点头，省略时是提出要求的人。 */
	user_id?: string;
}

export type BotDecision = "once" | "always" | "reject";

/** 推荐的一样东西，不认识的种类按 thing 显示。 */
export interface BotPick {
	kind: "place" | "song" | "video" | "page" | "thing";
	title: string;
	/** 一行补充，例如时长、价格。 */
	note?: string;
	/** 为什么挑它。 */
	reason?: string;
	url?: string;
	/** 与 {@link BotPicks.compare} 一一对应。 */
	values?: string[];
}

/** 一次推荐，开场白在正文里。 */
export interface BotPicks {
	/** 可以放在一起比的几项的名称。 */
	compare?: string[];
	items: BotPick[];
}

/** 一步里看的一张图片或一份文件，都来自聊天里的消息。 */
export interface BotStepAttachment {
	message_id: string;
	/** 文件名，图片没有。 */
	name?: string;
	/** 文件一共几页，不知道时省略。 */
	pages?: number;
}

/** 生成过程中的一步：一段思考，或一次工具调用。 */
export interface BotToolCall {
	id?: string;
	/** 工具调用时省略。 */
	kind?: "think";
	name: string;
	/** 适合这一步的图标，取值由 MofuBot 的接入协议约定。 */
	icon?: string;
	/** 检索词、网址等使用的对象。 */
	detail?: string;
	/** 思考的内容。 */
	text?: string;
	sources?: BotSource[];
	/** 分给几个帮手同时去做的事。 */
	tasks?: BotStepTask[];
	plan?: BotPlanItem[];
	/** 命令输出的末尾。 */
	output?: string;
	/** 输出前面省略的行数。 */
	omitted?: number;
	files?: BotFileChange[];
	attachments?: BotStepAttachment[];
	status: "running" | "completed" | "failed";
	/** 早先回复的参数与返回内容原文。 */
	arguments?: string;
	result?: string;
	error?: string;
	/** 毫秒。 */
	duration_ms?: number;
}

/** 没有写完的原因：模型连不上、额度用完、到长度上限、没人点头、用时太长。 */
export type BotReplyReason = "model" | "quota" | "length" | "approval" | "timeout";

export interface BotReply {
	status: "pending" | "thinking" | "streaming" | "completed" | "failed";
	/** 早先回复的思考内容；现在写在 tool_calls 里。 */
	thinking?: string;
	/** 思考过程默认展开，由管理员按灵伴设置。 */
	thinking_default_expanded?: boolean;
	revision: number;
	updated_at: string;
	model?: string;
	tokens?: number;
	/** 一共用了多久，毫秒。 */
	duration_ms?: number;
	/** 还在写，并且能让它停下。 */
	stoppable?: boolean;
	/** 没有写完时，表示是有人让它停下的。 */
	stopped_by_user?: boolean;
	/** 没有写完的原因。 */
	problem?: string;
	/** 原因的类别，不认识的省略。 */
	reason?: BotReplyReason;
	/** 额度什么时候恢复，不知道时省略。 */
	resets_at?: string;
	choices?: BotChoice[];
	approval?: BotApproval;
	picks?: BotPicks;
	/** 每次快照都是完整累积列表，省略或空数组表示没有过程。 */
	tool_calls?: BotToolCall[];
}

export interface ChatMember {
	user: ChatUser;
	role: MemberRole;
	joined_at: string;
	is_muted: boolean;
	/** 是否在线；隐身成员对其他人恒为 false，机器人不计在线。 */
	online: boolean;
	/** 成员当前是否允许在本会话发言；被禁言为 false。 */
	can_speak: boolean;
	/** 禁言截止时间（RFC3339）；未禁言或永久禁言为 null/undefined。 */
	silenced_until?: string | null;
	/** 可选禁言原因。 */
	silenced_reason?: string;
	/** 机器人简介，未填或真人时没有。 */
	description?: string;
	/** 谁请进来的；只有会话详情里的灵伴带，以前没记下的省略。 */
	invited_by?: ChatUser;
}

export interface SetMemberSilencedInput {
	silenced: boolean;
	duration_seconds?: number | null;
	reason?: string;
}

/** 机器人接受的一个以 `/` 开头的命令。 */
export interface ChatBotCommand {
	/** 不含开头的斜杠。 */
	name: string;
	aliases?: string[];
	description?: string;
	/** 提供它的插件名称，机器人自己的命令没有。 */
	source?: string;
	/** 只有网站管理员能用。 */
	admin?: boolean;
	/** 要同时 @ 机器人才执行。 */
	requires_mention?: boolean;
}

/** 会话里一个机器人和它接受的命令。 */
export interface ChatBotCommands {
	bot: ChatUser;
	commands: ChatBotCommand[];
}

export interface ChatMedia {
	id: string;
	url: string;
	thumbnail?: string;
	mime_type: string;
	size: number;
	width?: number;
	height?: number;
	alt?: string;
	/** 仅文件消息返回。 */
	name?: string;
	emoji_size?: "emoji" | "sticker";
	/** 视频能选的几档，从清楚到省流量，含 url 这一份；只有一档时省略。 */
	qualities?: ChatVideoQuality[];
}

export interface ChatVideoQuality {
	quality: WatchQuality;
	/** 发的人还没传完时没有。 */
	url?: string;
	size?: number;
}

/** 按本站推文 ID 读取的当前内容；`is_deleted` 时仅保留 ID 与删除标记。 */
export interface SharedTweet {
	id: string;
	author?: ChatUser;
	content?: string;
	images?: TweetImageRef[];
	created_at?: string;
	is_deleted: boolean;
	/** 被分享推文的下一层引用 ID，目标删除后仍保留。 */
	quote_of?: string;
	external_tweet?: ExternalTweet | null;
	quoted_tweet?: QuotedTweet | null;
}

/** 发送时保存的歌曲资料，历史展示不查询音乐服务。 */
export interface MusicShare {
	track_id: string;
	title: string;
	artists: string[];
	/** 毫秒。 */
	duration_ms: number;
	cover_url: string;
}

export interface ChatMessageReference {
	id: string;
	sender: ChatUser;
	type: Exclude<MessageType, "system">;
	content?: string;
	media?: ChatMedia;
	is_deleted: boolean;
	/** 由发送者自己撤回；省略时是管理员删的。 */
	is_recalled?: boolean;
}

export interface ChatMessage {
	poll?: {
		question: string;
		options: { id: string; text: string }[];
		multi_select: boolean;
		tally?: { option_id: string; votes: number }[];
		total_voters: number;
		/** 自己选中的选项，没投时为空；跨站的群里查不到，省略。 */
		mine?: string[];
		/** 各选项最近投票的至多三个人，键是选项 id；跨站的群里省略。 */
		voters?: Record<string, ChatUser[]>;
		closed: boolean;
		/** 跨站的投票要等持有站点确认。 */
		ready: boolean;
	};
	/** 外站机器人的权限申请或执行确认。 */
	card?: {
		content: CardState;
		/** 机器人的联邦地址 */
		bot: string;
		fallback?: string;
		/** 卡片里提到的人，key 为联邦地址；本站查不到的缺省 */
		people: Record<string, CardPerson>;
	};
	/** 转发来的消息最初的作者；没带来源时省略。 */
	forwarded_from?: ChatUser;
	/** 仅发送者可见，与发送请求的 Idempotency-Key 一致。 */
	client_message_id?: string;
	id: string;
	conversation_id: string;
	sender: ChatUser;
	bot_reply?: BotReply;
	/** 灵伴答完手上的才会回这条。 */
	bot_queued?: boolean;
	type: MessageType;
	content?: string;
	/** 正文中 [name:uuid] 自定义表情占位符的解析结果，key 为完整占位符（含方括号） */
	custom_emote?: Record<string, CommentEmoteRef>;
	/** 正文中 @(username:id) 用户提及占位符的解析结果（不含全体提及），key 为完整占位符；解析不到的占位符缺省，由前端按 username 兜底 */
	mentions?: Record<string, ChatUser>;
	/** 图片或视频消息的媒体列表，按输入流顺序；非媒体消息缺省 */
	media?: ChatMedia[];
	shared_tweet?: SharedTweet;
	music_share?: MusicShare;
	reply_to?: ChatMessageReference;
	reactions: AggregatedReaction[];
	/** 已读回执；仅自己发送的非系统消息附带（见 CONTEXT.md「已读回执」词条） */
	is_deleted: boolean;
	/** 由发送者自己撤回；省略时是管理员删的。 */
	is_recalled?: boolean;
	deleted_at?: string;
	/** 最后编辑时间；缺省表示从未编辑 */
	edited_at?: string;
	created_at: string;
}
/** 会话成员的阅读位置；从未读过的成员只有 `user`。 */
export interface ChatReadPosition {
	user: ChatUser;
	last_message_id?: string;
	/** 最后读到的消息的创建时间，与消息 ID 一起决定读没读到。 */
	last_message_at?: string;
	/** 最近一次标记阅读的时间。 */
	read_at?: string;
}

/** `read.advanced` 事件数据。 */
export interface ChatReadAdvancedEventData extends Omit<ChatReadPosition, "user"> {
	conversation_id: string;
	user_id: string;
}

export interface ChatConversation {
	id: string;
	kind: ConversationKind;
	title: string;
	owner: ChatUser;
	members?: ChatMember[];
	last_message?: ChatMessage;
	/** 灵伴还在写的回复，先写的在前；只有会话列表带。 */
	active_replies?: ChatMessage[];
	unread_count: number;
	/** 未读消息中提及当前用户（含 @所有人）的条数。 */
	unread_mention_count?: number;
	/** 频道简介；其它形态省略。 */
	description?: string;
	/** 频道归档时间；归档后只读。 */
	archived_at?: string;
	/** 自己把会话放在列表最前面。 */
	is_pinned?: boolean;
	created_at: string;
	updated_at: string;
	/** 只有房主、房管和灵伴能说话。 */
	only_admins_speak?: boolean;
	/** 普通成员隔这么多秒才能再发一条，0 为不限。 */
	slow_mode_seconds?: number;
	/** 普通成员拉的人要房主或房管同意。 */
	join_approval?: boolean;
	/** 自己被移出了，只能翻那之前的消息。 */
	removed?: { at: string; by?: ChatUser };
	federation?: {
		local_room_id: string;
		federated: boolean;
		role: "none" | "owner" | "mirror";
		owner_domain?: string;
		read_only: boolean;
	};
}

/** 房间里说话和进来的规则。 */
export interface RoomRules {
	only_admins_speak: boolean;
	slow_mode_seconds: number;
	join_approval: boolean;
}

/** 一条被举报的消息，每人只算最近一次。 */
export interface MessageReport {
	message: ChatMessage;
	reasons: { user: ChatUser; reason: string; created_at: string }[];
}

/** 房主和房管做过的一件事。 */
export interface RoomLog {
	id: number;
	actor?: ChatUser;
	action:
		| "mute"
		| "unmute"
		| "remove"
		| "unban"
		| "promote"
		| "demote"
		| "transfer"
		| "only_admins_speak"
		| "slow_mode"
		| "join_approval"
		| "accept_join"
		| "decline_join"
		| "resolve_report";
	target?: ChatUser;
	/** 禁言时长，移出时一并做的事，或规则改成的值。 */
	detail?: string;
	created_at: string;
}

/** 管理页的内容，新的在前。 */
export interface RoomManagement {
	join_requests: { user: ChatUser; invited_by: ChatUser; created_at: string }[];
	reports: MessageReport[];
	banned: ChatUser[];
	logs: RoomLog[];
}

export interface CreateConversationInput {
	kind: ConversationKind;
	title?: string;
	participant_ids: string[];
}

export interface SendMessageInput {
	type: Exclude<MessageType, "system">;
	content?: string;
	media_ids?: string[];
	/** 视频有哪几档，第一档是 media_ids 里这份，其余随后补上。 */
	video_qualities?: WatchQuality[];
	shared_tweet_id?: string;
	music_track_id?: string;
	reply_to_id?: string;
}

export interface EditChatMessageInput {
	content: string;
	/** 图片消息修订后的媒体 ID 列表（整体替换，至少一张）；非图片消息省略 */
	media_ids?: string[];
}

export interface ChatEvent {
	/** 生成中的回复更新不带 ID，不能断线补发。 */
	id?: string;
	type:
		| "message.created"
		| "message.updated"
		| "room.invited"
		| "conversation.created"
		| "member.changed"
		| "message.deleted"
		| "pins.updated"
		| "management.updated"
		| "messages.cleared"
		| "message.reaction.updated"
		| "read.advanced"
		| "typing.updated"
		| "message.draft"
		| "presence.updated";
	version: number;
	occurred_at: string;
	data: Record<string, unknown>;
	/** 新消息正文中自定义表情的解析结果；关系按当前事件接收者计算。 */
	custom_emote?: Record<string, CommentEmoteRef>;
	/** message.created 附带的完整消息快照，供前端直接合入缓存。 */
	message?: ChatMessage;
}

/** 当前用户的聊天设置。 */
export interface ChatSettings {
	/** 为 true 时对其他成员显示为离线。 */
	hide_online: boolean;
}

/** presence.updated 事件的 data 载荷；不持久化，仅供实时推送消费。 */
export interface ChatPresenceEventData {
	user_id: string;
	online: boolean;
	ttl_ms?: number;
}

/** typing.updated 事件的 data 载荷；不持久化，仅供实时推送消费。 */
export interface ChatTypingEventData {
	conversation_id: string;
	user_id: string;
	is_typing: boolean;
	ttl_ms?: number;
}

/** message.draft 事件的 data 载荷：其他站点正在生成的消息的当前全文，不持久化。 */
export interface ChatDraftEventData {
	conversation_id: string;
	user_id: string;
	/** 与正式消息的 message.created 事件里的 txn_id 相同。 */
	txn_id: string;
	/** 逐次递增。 */
	rev: number;
	/** 撤回时缺省。 */
	content?: string;
	cancelled: boolean;
	ttl_ms?: number;
}

export interface PushConfig {
	public_key: string;
	enabled: boolean;
	subscribed: boolean;
}

export interface PushSubscriptionInput {
	endpoint: string;
	keys: {
		p256dh: string;
		auth: string;
	};
	show_preview: boolean;
}

export interface ChatUnreadCount {
	unread_count: number;
	unread_mention_count?: number;
}

import type { ExternalTweet, QuotedTweet, TweetImageRef } from "@entities/tweet/model/types";

/** 频道目录项（GET /chat/channels）。 */
export interface ChatChannel {
	id: string;
	title: string;
	description: string;
	/** 当前在场人数，含 Bot。 */
	member_count: number;
	joined: boolean;
	muted: boolean;
	archived_at: string | null;
	created_at: string;
	/** 在场的 Bot，仅后台列表返回。 */
	bots?: { id: string; name: string }[];
}

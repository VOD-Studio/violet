/** 接入协议的类型。字段含义以 `protocol/README.md` 为准，与 Go 侧保持一致。 */

export const PROTOCOL_VERSION = 1;
export const MAX_DOCUMENTS_PER_PUSH = 100;
export const MAX_REVOCATIONS = 1000;

export interface SiteInfo {
	name: string;
	url: string;
	description?: string;
	locale?: string;
	/** 允许嵌入聊天窗口的页面来源，例如 `https://example.com` */
	origins: string[];
	/** 聊天室里能以卡片显示的内容种类，description 告诉模型编号从哪里来 */
	cards?: { type: string; title: string; description: string }[];
	/** 聊天室能不能播放语音消息 */
	voice?: boolean;
	/** 聊天室里的人能不能让 MofuBot 代办事情，设置 `onAsk` 后自动为真 */
	chat_actions?: boolean;
	/** 聊天室能显示回答过程，并按编号更新已经发出的发言 */
	chat_process?: boolean;
	/** 有人点歌时能不能提供原曲，设置 `onSong` 后自动为真 */
	songs?: boolean;
	/** 能直接写进聊天文字的公开表情，例如 `[doge]`，常用的排在前面 */
	emojis?: string[];
}

/** 网站已经上线的一个版本，会原样发到群里，只写所有人都能看的内容 */
export interface Release {
	version: string;
	/** RFC 3339 时间，用来判断哪些版本还没有告诉过大家 */
	published_at: string;
	/** 完整说明所在的页面，可以是以 / 开头的站内路径 */
	url?: string;
	sections: { title: string; changes: string[] }[];
}

/** 对所有人公开的一份内容。只有部分用户可见的内容应登记为查询功能，不要推送。 */
export interface Document {
	id: string;
	type: string;
	type_label?: string;
	title: string;
	summary?: string;
	body: string;
	url: string;
	author?: string;
	tags?: string[];
	metadata?: Record<string, string>;
	/** ISO 8601 时间 */
	updated_at: string;
	/** 内容变化时必须变化 */
	revision: string;
}

export interface ManifestEntry {
	id: string;
	revision: string;
}

/** `read` 直接执行；`write` 执行后告知；`confirm` 必须先由用户本人确认 */
export type Risk = "read" | "write" | "confirm";

export interface FunctionSpec {
	name: string;
	title: string;
	description: string;
	group?: string;
	/** 描述参数对象的 JSON Schema */
	parameters?: Record<string, unknown>;
	risk: Risk;
	/** 未登录访客是否可用，只允许用于 `read` 或页面功能 */
	public?: boolean;
	/** 只提供给身份标记为管理员的用户，不代替权限校验 */
	admin?: boolean;
	/** 以 MofuBot 自己的账号执行，例如发布自己的动态，risk 必须为 write */
	own?: boolean;
	/** 仅用于展示，权限由网站在执行时校验 */
	permission?: string;
	keywords?: string[];
}

export interface Call {
	id: string;
	function: string;
	arguments: unknown;
	identity?: string;
	/** 为真时以 MofuBot 自己的账号执行，此时没有 identity */
	own?: boolean;
	/** 不为空时是有人在聊天室里提出这件事，此时没有 identity，必须请发这条消息的人本人确认 */
	asker?: ChatAsker;
	/** MofuBot 为这次发布画的图，data URL */
	images?: string[];
	expires_at: string;
}

/** 聊天室里提出要求的那条消息 */
export interface ChatAsker {
	room_id: string;
	message_id: string;
}

export interface Confirmation {
	id: string;
	title: string;
	summary?: string;
	details?: { label: string; value: string }[];
	danger?: boolean;
	expires_at: string;
}

/** 转发来的一条消息，name 是原来的发言者 */
export interface ForwardedMessage {
	name?: string;
	text?: string;
	/** data URL */
	images?: string[];
	/** 这条消息里又转发的聊天记录 */
	forward?: ForwardedMessage[];
}

/** 转交给 MofuBot 的一条聊天消息。相同的消息 id 会覆盖之前的内容 */
export interface ChatRoom {
	id: string;
	name?: string;
	/** 只有对方与 MofuBot 的私聊 */
	direct?: boolean;
	/** 一篇内容下的评论区 */
	comments?: boolean;
}

/** 询问一个聊天室里能用哪些命令 */
export interface ChatCommandsRequest {
	room: ChatRoom;
	/** 询问的人是网站管理员，为真时也列出只给管理员的命令 */
	admin?: boolean;
}

/** 一个以 / 开头的命令 */
export interface ChatCommand {
	/** 不含开头的斜杠 */
	name: string;
	/** 同样能用的其他写法，例如中文名 */
	aliases?: string[];
	description: string;
	/** 提供它的插件的名称，MofuBot 自己的命令没有 */
	source?: string;
	/** 只有网站管理员能用 */
	admin?: boolean;
	/** 要同时 @ MofuBot 才执行 */
	requires_mention?: boolean;
}

export interface ChatIncoming {
	room: ChatRoom;
	message: {
		id: string;
		/** automated 标记自动账号，self 标记 MofuBot 自己，admin 标记网站管理员 */
		sender: { id: string; name: string; automated?: boolean; self?: boolean; admin?: boolean };
		text: string;
		/** data URL */
		images?: string[];
		/** data URL，支持 wav、mp3、ogg、m4a 和 webm */
		voice?: string;
		/** 转发来的消息，按时间排列 */
		forward?: ForwardedMessage[];
		reply_to?: string;
		/** 被回复的消息，self 标记那是 MofuBot 说的 */
		quote?: { name: string; text: string; self?: boolean };
		mentioned?: boolean;
		deleted?: boolean;
		sent_at: string;
	};
}

export interface ChatOutgoing {
	id: string;
	room_id: string;
	/** `<@用户 ID>` 表示 @ 对方 */
	text?: string;
	reply_to?: string;
	/** 为真时只表示正在输入 */
	typing?: boolean;
	/** data URL */
	sticker?: string;
	/** MofuBot 生成的图片，data URL */
	image?: string;
	/** MofuBot 说的一段语音，data URL，此时 text 是说的内容 */
	voice?: string;
	/** 要分享的内容，type 来自登记的 cards */
	card?: { type: string; id: string };
	/** 有它时同一个 id 会发来多次，每次都是完整内容，直到 state 为 done 或 stopped */
	process?: ChatProcess;
}

export interface ChatProcess {
	/** working 在思考或使用工具；writing 正在写，text 是已写出的部分；stopped 没有说完 */
	state: "working" | "writing" | "done" | "stopped";
	steps?: Step[];
}

export interface Step {
	id: string;
	kind: "think" | "tool";
	title?: string;
	/** 适合这一步的图标，取值见接入协议，不认识的当作 tool */
	icon?: string;
	detail?: string;
	/** 思考的内容 */
	text?: string;
	/** running、ok，其他值都表示没有成功 */
	status: string;
	sources?: { title: string; url: string }[];
	/** 这一步分给几个助手同时去做的事 */
	tasks?: StepTask[];
	/** 用时的毫秒数 */
	ms?: number;
}

/** 分头去做的一件事 */
export interface StepTask {
	/** 交代的事情 */
	title: string;
	/** 取值与 Step 相同 */
	status: string;
	/** 正在用的功能和对象，在思考或已经结束时没有 */
	note?: string;
	/** 用时的毫秒数 */
	ms?: number;
}

export interface SiteEvent {
	type: string;
	call?: Call;
	chat?: ChatOutgoing;
	profile?: Profile;
	song?: SongRequest;
}

/** 有人在聊天室里点的一首歌，MofuBot 想要它的原曲来翻唱 */
export interface SongRequest {
	id: string;
	title: string;
	/** 对方说了歌手时才有 */
	artist?: string;
	/** 对方说了版本时才有，例如“抖音版” */
	version?: string;
	expires_at: string;
}

/** 网站找到的原曲 */
export interface OriginalSong {
	title: string;
	version?: string;
	/** 完整的歌，data URL，支持 mp3、wav、flac 和 ogg，最大 20 MB */
	audio: string;
}

/** MofuBot 现在使用的人设 */
export interface Profile {
	name: string;
	/** data URL 或 https 地址，人设没有头像时省略 */
	avatar?: string;
}

export interface CallResult {
	status: "ok" | "error" | "confirmation_required" | "rejected";
	content?: unknown;
	error?: { code: string; message: string };
	confirmation?: Confirmation;
}

/** 网站签发给当前用户的身份 */
export interface Identity {
	sub: string;
	name: string;
	avatar?: string;
	admin?: boolean;
	/** 留空时随机生成；自行指定可用于撤销授权 */
	jti?: string;
}

export interface VerifiedIdentity extends Identity {
	jti: string;
	iat: number;
	exp: number;
}

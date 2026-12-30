/**
 * 会话展示辅助：会话命名、对方解析与消息预览/时间格式化。
 */

import { formatTime as formatClockTime } from "@shared/lib/date";
import { stripPlaceholdersForPreview } from "@shared/ui/rich-text-input/use-rich-text-input";
import type { ChatConversation, ChatMessage } from "../model/types";
import { isBotReplyActive } from "./bot-process";

/** 房间与频道都是多人会话：显示发送者、在线人数、已读人数，支持 Bot 斜杠命令。 */
export function isGroupKind(kind: ChatConversation["kind"]): boolean {
	return kind === "room" || kind === "channel";
}

/** 能不能发起投票。跨站房间的投票只能由持有房间的站点发起。 */
export function canStartPoll({ kind, federation }: Pick<ChatConversation, "kind" | "federation">) {
	return isGroupKind(kind) && (!federation?.federated || federation.role === "owner");
}

export function conversationLabel(conversation: ChatConversation, currentUserID?: string) {
	if (conversation.kind === "saved") return "收藏";
	if (conversation.kind === "channel") return `#${conversation.title}`;
	if (conversation.title) return conversation.title;
	const participants =
		conversation.members?.filter((member) => member.user.id !== currentUserID) ?? [];
	if (conversation.kind === "direct") {
		return participants[0]?.user.display_name ?? conversation.owner.display_name;
	}
	return (
		participants.map((member) => member.user.display_name).join("、") ||
		conversation.owner.display_name
	);
}

export function conversationTargetUser(
	conversation: ChatConversation,
	currentUserID?: string,
): ChatConversation["owner"] {
	if (conversation.kind === "direct") {
		const participant = conversation.members?.find(
			(member) => member.user.id !== currentUserID,
		);
		if (participant) return participant.user;
		if (conversation.owner.id !== currentUserID) return conversation.owner;
	}
	return conversation.owner;
}

export function messagePreview(message: ChatMessage) {
	if (message.is_deleted) return message.is_recalled ? "撤回了一条消息" : "消息已删除";
	if (message.poll) return `投票：${message.poll.question}`;
	if (message.type === "music_share") {
		return "分享了一首歌曲";
	}
	if (message.type === "image")
		return (
			stripPlaceholdersForPreview(message.content ?? "", message.mentions).trim() ||
			"发送了一张图片"
		);
	if (message.type === "video")
		return (
			stripPlaceholdersForPreview(message.content ?? "", message.mentions).trim() ||
			"发送了一段视频"
		);
	if (message.type === "voice")
		return `[语音] ${stripPlaceholdersForPreview(message.content ?? "", message.mentions).trim()}`.trim();
	if (message.type === "file")
		return (
			stripPlaceholdersForPreview(message.content ?? "", message.mentions).trim() ||
			`发送了文件：${message.media?.[0]?.name ?? ""}`
		);
	if (message.type === "tweet_share")
		return (
			stripPlaceholdersForPreview(message.content ?? "", message.mentions).trim() ||
			"分享了一条推文"
		);
	return (
		stripPlaceholdersForPreview(message.content ?? "", message.mentions).trim() ||
		(isBotReplyActive(message.bot_reply)
			? "正在回复…"
			: message.bot_reply
				? "没有说话"
				: "文本消息")
	);
}

/**
 * 图片消息可渲染正文：content 自带 ![img:id] 携带环绕位置；缺失占位符的媒体
 * （旧格式单图纯文字说明）按顺序前置，保证每张图都能内联渲染。
 */
export function imageBubbleContent(message: ChatMessage): string {
	const content = message.content ?? "";
	const missing = (message.media ?? []).filter((m) => !content.includes(`![img:${m.id}]`));
	const prefix = missing.map((m) => `![img:${m.id}]`).join("");
	return content ? prefix + content : prefix;
}

export function formatRelativeTime(value: string) {
	const date = new Date(value);
	const now = new Date();
	const diffMs = now.getTime() - date.getTime();
	const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

	// diffMs 为负（服务器时钟略快于本机的实时消息）时 floor 得 -1，曾显示「-1天前」；
	// 未来时间一律按当天时钟显示
	if (diffDays === 0 || diffMs < 0) {
		return formatClockTime(value);
	}
	if (diffDays === 1) {
		return "昨天";
	}
	if (diffDays < 7) {
		return `${diffDays}天前`;
	}
	return `${date.getMonth() + 1}/${date.getDate()}`;
}

const MENTION_TOKEN_RE = /@\([a-zA-Z0-9_-]{1,32}:([a-zA-Z0-9_-]+)\)/g;

/** 判断消息正文是否包含指向当前用户或全体的合法提及占位符。 */
export function contentMentionsUser(
	content: string | undefined,
	userID: string | undefined,
): boolean {
	if (!content || !userID) return false;
	const target = userID.toLowerCase();
	for (const match of content.matchAll(MENTION_TOKEN_RE)) {
		const id = match[1]?.toLowerCase();
		if (id === "all" || id === target) return true;
	}
	return false;
}

/** 置顶的会话挪到最前面，其余顺序不变。 */
export function pinnedFirst(conversations: readonly ChatConversation[]): ChatConversation[] {
	return [
		...conversations.filter(({ is_pinned }) => is_pinned),
		...conversations.filter(({ is_pinned }) => !is_pinned),
	];
}

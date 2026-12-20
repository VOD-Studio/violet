import type { AggregatedReaction } from "@entities/reaction/model/types";
import { EmojiReactions } from "@features/emojis/ui/EmojiReactions";
import { useAddChatMessageReaction, useRemoveChatMessageReaction } from "../api/queries";

export interface MessageReactionsProps {
	conversationId: string;
	messageId: string;
	currentUserId: string;
	reactions: AggregatedReaction[];
	/** 尚未发送成功的消息保留禁用的添加入口，确认后不产生版面位移。 */
	disabled?: boolean;
	/** 已删除的消息没有回应入口。 */
	deleted?: boolean;
	/** 只读会话（归档频道、归档的联邦会话）照常显示已有回应，但不能增删。 */
	readOnly?: boolean;
	/** 回应条与消息气泡保持同侧对齐。 */
	mine: boolean;
}

export function MessageReactions({
	conversationId,
	messageId,
	currentUserId,
	reactions,
	disabled = false,
	deleted = false,
	readOnly = false,
	mine,
}: MessageReactionsProps) {
	const add = useAddChatMessageReaction(conversationId, messageId);
	const remove = useRemoveChatMessageReaction(conversationId, messageId);
	return (
		<EmojiReactions
			reactions={reactions}
			currentUserId={currentUserId}
			isLoggedIn={Boolean(currentUserId)}
			onAdd={deleted || readOnly ? undefined : (emojiId) => add.mutate(emojiId)}
			onRemove={(emojiId) => remove.mutate(emojiId)}
			allowSelected
			collapseAfter={6}
			disabled={disabled || readOnly || add.isPending || remove.isPending}
			className={`${mine ? "justify-end" : "justify-start"} [--v-reaction-surface:var(--card)]`}
		/>
	);
}

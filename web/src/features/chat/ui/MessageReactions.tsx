import type { AggregatedReaction } from "@entities/reaction/model/types";
import { EmojiReactions } from "@features/emojis/ui/EmojiReactions";
import { SmilePlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

/**
 * 无已有回应的消息先渲染轻量触发按钮，等到悬停、聚焦或点击时再挂载完整表情目录与变更钩子，
 * 避免切换房间时对 50 条气泡同步初始化全套查询与弹层树。
 */
export function MessageReactions(props: MessageReactionsProps) {
	const [activated, setActivated] = useState(props.reactions.length > 0);
	const [autoOpen, setAutoOpen] = useState(false);

	if (props.reactions.length === 0 && !activated) {
		if (props.deleted || props.readOnly || !props.currentUserId) {
			return null;
		}
		return (
			<div
				className={`v-reaction ${props.mine ? "justify-end" : "justify-start"} [--v-reaction-surface:var(--lake-bubble,var(--card))]`}
			>
				<button
					type="button"
					className="v-reaction__add"
					aria-label="添加回应"
					aria-disabled={props.disabled || undefined}
					onPointerEnter={() => {
						if (!props.disabled) setActivated(true);
					}}
					onFocus={() => {
						if (!props.disabled) setActivated(true);
					}}
					onClick={() => {
						if (props.disabled) return;
						setAutoOpen(true);
						setActivated(true);
					}}
				>
					<SmilePlus aria-hidden="true" className="size-3.5" />
				</button>
			</div>
		);
	}

	return (
		<ActiveMessageReactions
			{...props}
			autoOpen={autoOpen}
			onAutoOpenHandled={() => setAutoOpen(false)}
		/>
	);
}

function ActiveMessageReactions({
	conversationId,
	messageId,
	currentUserId,
	reactions,
	disabled = false,
	deleted = false,
	readOnly = false,
	mine,
	autoOpen,
	onAutoOpenHandled,
}: MessageReactionsProps & { autoOpen: boolean; onAutoOpenHandled: () => void }) {
	const rootRef = useRef<HTMLDivElement>(null);
	const add = useAddChatMessageReaction(conversationId, messageId);
	const remove = useRemoveChatMessageReaction(conversationId, messageId);

	useEffect(() => {
		if (!autoOpen) return;
		onAutoOpenHandled();
		rootRef.current?.querySelector<HTMLButtonElement>(".v-reaction__add")?.click();
	}, [autoOpen, onAutoOpenHandled]);

	return (
		<div ref={rootRef} className="contents">
			<EmojiReactions
				reactions={reactions}
				currentUserId={currentUserId}
				isLoggedIn={Boolean(currentUserId)}
				onAdd={deleted || readOnly ? undefined : (emojiId) => add.mutate(emojiId)}
				onRemove={(emojiId) => remove.mutate(emojiId)}
				allowSelected
				collapseAfter={6}
				disabled={disabled || readOnly}
				className={`${mine ? "justify-end" : "justify-start"} [--v-reaction-surface:var(--lake-bubble,var(--card))]`}
			/>
		</div>
	);
}

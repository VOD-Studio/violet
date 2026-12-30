import { useRemovedMessages } from "../model/removed-messages";
import type { ChatMessage } from "../model/types";

export interface MessageNoteProps {
	/** 系统消息，或者已经撤回、被删除的消息。 */
	message: ChatMessage;
	currentUserID: string;
	registerNode?: (messageID: string, node: HTMLElement | null) => void;
	/** 把撤回的文字放回输入框；现在不能说话时不给。 */
	onReedit?: (text: string) => void;
}

/** 对话中间的一行说明，不属于任何人的一组。 */
export function MessageNote({ message, currentUserID, registerNode, onReedit }: MessageNoteProps) {
	const removed = useRemovedMessages((state) => state.texts[message.id]);
	return (
		<div
			ref={(node) => registerNode?.(message.id, node)}
			data-testid={`chat-message-${message.id}`}
			className={
				removed === undefined
					? "my-2.5 text-center"
					: "my-2.5 animate-in text-center delay-150 duration-300 fill-mode-backwards fade-in motion-reduce:animate-none"
			}
		>
			<p className="inline-block px-3 text-[13px] wrap-anywhere text-muted-foreground">
				{describe(message, currentUserID, removed !== undefined)}
				{message.is_recalled && removed && onReedit && (
					<button
						type="button"
						className="ms-2 rounded font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
						onClick={() => onReedit(removed)}
					>
						重新编辑
					</button>
				)}
			</p>
		</div>
	);
}

function describe(message: ChatMessage, currentUserID: string, byMe: boolean) {
	if (!message.is_deleted) return message.content;
	const mine = message.sender.id === currentUserID;
	const name = message.sender.display_name || message.sender.username;
	if (message.is_recalled) return mine ? "你撤回了一条消息" : `${name} 撤回了一条消息`;
	if (byMe) return `你删掉了 ${name} 的一条消息`;
	return mine ? "你的一条消息被管理员删掉了" : `${name} 的一条消息被管理员删掉了`;
}

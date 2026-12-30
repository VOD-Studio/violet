import { useMemo } from "react";
import { ChatMessageContent } from "../ChatMessageContent";

export interface ThoughtProps {
	text: string;
	className?: string;
}

/** 想的内容，按 Markdown 显示。里面的链接只是提到，不另外列出卡片。 */
export function Thought({ text, className }: ThoughtProps) {
	const body = useMemo(() => ({ links: [], linkOnly: false, displayContent: text }), [text]);
	return (
		<ChatMessageContent
			content={text}
			variant="bot"
			separateLinkCards={body}
			className={className}
		/>
	);
}

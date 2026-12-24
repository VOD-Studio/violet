import { type ReactNode, useEffect, useState } from "react";
import { botSteps, isBotReplyActive } from "../lib/bot-process";
import type { BotReply, ChatMessage } from "../model/types";
import { BotProcess, BotSourceStack } from "./BotProcess";
import { BubbleShell, type BubbleShellProps } from "./bubble-shell";
import { ChatMessageContent, type ChatMessageContentProps } from "./ChatMessageContent";

/** 画图等步骤会有一阵没有更新，超过这个时间才当作停下。 */
const STALLED_AFTER_MS = 120_000;

function useStalled(reply: BotReply | undefined, active: boolean): boolean {
	const updatedAt = reply?.updated_at;
	const [stalled, setStalled] = useState(false);
	useEffect(() => {
		if (!active || !updatedAt) {
			setStalled(false);
			return;
		}
		const remaining = STALLED_AFTER_MS - (Date.now() - Date.parse(updatedAt));
		setStalled(remaining <= 0);
		if (remaining <= 0) return;
		const timer = window.setTimeout(() => setStalled(true), remaining);
		return () => window.clearTimeout(timer);
	}, [active, updatedAt]);
	return stalled;
}

/** 自动账号文字消息的内容与气泡外观。 */
export interface BotReplyMessageProps
	extends Pick<BubbleShellProps, "themeId" | "firstInGroup" | "lastInGroup"> {
	message: ChatMessage;
	viewerID: string;
	emote?: ChatMessage["custom_emote"];
	onImage?: ChatMessageContentProps["onImage"];
	replyPreview?: ReactNode;
	/** 正文只有表情时的放大展示，代替气泡。 */
	standalone?: ReactNode;
}

/** 自动账号的文字消息：过程在气泡上方，正文的展示规则和普通消息相同。 */
export function BotReplyMessage({
	message,
	viewerID,
	emote,
	onImage,
	replyPreview,
	standalone,
	...bubble
}: BotReplyMessageProps) {
	const reply = message.bot_reply;
	const active = isBotReplyActive(reply);
	const stalled = useStalled(reply, active);
	const live = active && !stalled;
	const steps = botSteps(reply, live);
	const unfinished = reply?.status === "failed" || stalled;
	return (
		<div
			data-testid="bot-reply"
			className="flex w-full min-w-0 max-w-full flex-col items-start text-start"
		>
			{(steps.length > 0 || (live && !message.content)) && (
				<BotProcess
					steps={steps}
					live={live}
					writing={message.content !== ""}
					seed={message.id}
				/>
			)}
			{standalone}
			{message.content && !standalone && (
				<BubbleShell mine={false} {...bubble}>
					{replyPreview}
					<ChatMessageContent
						content={message.content}
						emote={emote}
						mentions={message.mentions}
						onImage={onImage}
						variant="bot"
						viewerID={viewerID}
						// 还没写完的网址不去取预览
						separateLinkCards={
							live
								? { links: [], linkOnly: false, displayContent: message.content }
								: undefined
						}
					/>
				</BubbleShell>
			)}
			{!live && message.content && (
				<div className="mt-1 w-full min-w-0 empty:hidden">
					<BotSourceStack steps={steps} />
				</div>
			)}
			<p
				role="status"
				className={unfinished ? "text-xs text-muted-foreground not-first:mt-1" : "sr-only"}
			>
				{unfinished ? "没有写完" : live ? "正在回复" : ""}
			</p>
		</div>
	);
}

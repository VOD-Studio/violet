import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useBotReply, useBotReplyText } from "../hooks/use-bot-reply";
import { useMessageActions } from "../hooks/use-message-actions";
import type { BotApproval, ChatMessage } from "../model/types";
import { AgentPicks } from "./agent/AgentPicks";
import { ChatMessageContent, type ChatMessageContentProps } from "./ChatMessageContent";
import { LakeBubble, type LakeBubbleProps } from "./lake/LakeBubble";

/** 群里的正文超过这么高才收短，像素。 */
const LONG_TEXT = 400;

/** 到长度上限时末尾几个字的深浅，从最后一个字往前。 */
const UNFINISHED = [0.25, 0.45, 0.65, 0.85];

/** 群里很长的正文只露出开头，其余的另开一页接着读。 */
function LongText({ onRead, children }: { onRead?: () => void; children: ReactNode }) {
	const ref = useRef<HTMLDivElement>(null);
	const [long, setLong] = useState(false);
	useLayoutEffect(() => {
		const text = ref.current;
		if (!text || !onRead || typeof ResizeObserver === "undefined") return;
		const measure = () => setLong(text.offsetHeight > LONG_TEXT);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(text);
		return () => observer.disconnect();
	}, [onRead]);
	const cut = long && onRead;
	return (
		<>
			<div
				className={cn(
					cut && "max-h-75 overflow-hidden mask-b-from-[12.5rem] mask-b-to-[18.75rem]",
				)}
			>
				<div ref={ref}>{children}</div>
			</div>
			{cut && (
				<button
					type="button"
					onClick={onRead}
					className="-my-1 flex h-9 items-center gap-0.5 rounded-lg text-sm font-semibold text-(--lake-deep) focus-visible:outline-2 focus-visible:outline-ring"
				>
					接着读
					<ChevronRight {...iconProps(16)} aria-hidden />
				</button>
			)}
		</>
	);
}

/** 要点头的事：要做什么、执行哪条命令、会碰到什么。按钮在人那一侧。 */
function Request({ approval }: { approval: BotApproval }) {
	return (
		<section aria-label={approval.title} className="not-first:mt-2 wrap-anywhere">
			<p>{approval.title}</p>
			{approval.command && (
				<pre className="mt-1.75 max-h-48 overflow-y-auto font-mono text-[13px] leading-[1.6] whitespace-pre-wrap text-(--lake-deep)">
					{approval.command}
				</pre>
			)}
			{approval.detail && (
				<p className="mt-0.25 text-[13px] text-muted-foreground">{approval.detail}</p>
			)}
		</section>
	);
}

/** 灵伴文字消息的内容与气泡外观。 */
export interface BotReplyMessageProps extends Pick<LakeBubbleProps, "themeId" | "first" | "tail"> {
	viewerID: string;
	/** 在群或频道里，很长的正文收短。 */
	group?: boolean;
	emote?: ChatMessage["custom_emote"];
	onImage?: ChatMessageContentProps["onImage"];
	/** 名字和在回谁，放在正文上面。 */
	header?: ReactNode;
	/** 正文只有表情时的放大展示，代替气泡。 */
	standalone?: ReactNode;
}

/** 灵伴说的话。气泡里没有过程，还没开口时也就没有气泡。 */
export function BotReplyMessage({
	viewerID,
	group = false,
	emote,
	onImage,
	header,
	standalone,
	...bubble
}: BotReplyMessageProps) {
	const { message, reply, live, writing, fresh, approval, answer } = useBotReply();
	const { text, fade } = useBotReplyText();
	const openReader = useMessageActions()?.openReader;
	const writes = live || writing;
	const picks = writes ? undefined : reply?.picks;
	if (standalone) return standalone;
	if (!text && !picks && !approval) return <span data-bot-silent="" hidden />;
	return (
		<div data-testid="bot-reply" className="max-w-full">
			<LakeBubble mine={false} {...bubble}>
				<div className={cn("max-w-full", picks && "w-125")}>
					{header}
					{text && (
						<LongText
							onRead={group && openReader ? () => openReader(message) : undefined}
						>
							<ChatMessageContent
								content={text}
								// 话没说完时末尾留着几个淡字
								fade={!writes && reply?.reason === "length" ? UNFINISHED : fade}
								caret={writes && !approval}
								emote={emote}
								mentions={message.mentions}
								onImage={onImage}
								variant="bot"
								viewerID={viewerID}
								// 还没写完的网址不去取预览
								separateLinkCards={
									writes
										? { links: [], linkOnly: false, displayContent: text }
										: undefined
								}
							/>
						</LongText>
					)}
					{picks && (
						<AgentPicks
							message={message}
							picks={picks}
							rise={fresh}
							onAnswer={answer}
						/>
					)}
					{approval && <Request approval={approval} />}
				</div>
			</LakeBubble>
		</div>
	);
}

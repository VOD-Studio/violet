import { useQueryClient } from "@tanstack/react-query";
import { iconProps, WaterButton } from "@violet/ui";
import { cn } from "cn";
import { CircleStop, type LucideIcon, WifiOff, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { chatKeys } from "../api/keys";
import { useMessageActions, useMessageAnswer } from "../hooks/use-message-actions";
import { useStreamedText } from "../hooks/use-streamed-text";
import { botSteps, isBotReplyActive } from "../lib/bot-process";
import { isMessageJustArrived } from "../model/chat-live-replies";
import type { BotReply, ChatMessage } from "../model/types";
import { AgentApproval } from "./agent/AgentApproval";
import { AgentChoices } from "./agent/AgentChoices";
import { AgentPicks } from "./agent/AgentPicks";
import { ChangedFiles } from "./agent/ChangedFiles";
import { BotProcess, BotSourceStack } from "./BotProcess";
import { ChatMessageContent, type ChatMessageContentProps } from "./ChatMessageContent";
import { LakeBubble, type LakeBubbleProps } from "./lake/LakeBubble";

/** 无思考/工具步骤的机器人开始输出正文时，将「正在想」占位行平滑收拢而非瞬间抽走导致上方消息跳动。 */
function ProcessPresence({ visible, children }: { visible: boolean; children: ReactNode }) {
	const [prevVisible, setPrevVisible] = useState(visible);
	const [exiting, setExiting] = useState(false);
	if (prevVisible !== visible) {
		setPrevVisible(visible);
		setExiting(!visible);
	}
	useEffect(() => {
		if (!exiting) return;
		const timer = window.setTimeout(() => setExiting(false), 220);
		return () => window.clearTimeout(timer);
	}, [exiting]);
	if (!visible && !exiting) return null;
	return (
		<div
			inert={!visible}
			onTransitionEnd={(event) => {
				if (event.target === event.currentTarget && !visible) setExiting(false);
			}}
			className={cn(
				"grid w-full min-w-0 transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
				visible ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
			)}
		>
			<div className="min-h-0 overflow-hidden">{children}</div>
		</div>
	);
}

/** 画图等步骤会有一阵没有更新，超过这个时间才当作停下。 */
const STALLED_AFTER_MS = 120_000;

function useStalled(reply: BotReply | undefined, active: boolean): boolean {
	const updatedAt = reply?.updated_at;
	const revision = reply?.revision;
	const [stalled, setStalled] = useState(false);
	const seenRef = useRef<{ updatedAt?: string; revision?: number }>({});
	useEffect(() => {
		if (!active || !updatedAt) {
			seenRef.current = {};
			setStalled(false);
			return;
		}
		const prev = seenRef.current;
		// 挂起后若又收到新 revision 或 updated_at，说明流确实活着，改按本地收包时刻起算，不受端到端时钟偏差影响。
		const advanced =
			prev.updatedAt !== undefined &&
			(prev.updatedAt !== updatedAt || prev.revision !== revision);
		seenRef.current = { updatedAt, revision };
		const parsed = Date.parse(updatedAt);
		const remaining =
			advanced || Number.isNaN(parsed)
				? STALLED_AFTER_MS
				: Math.min(STALLED_AFTER_MS, STALLED_AFTER_MS - (Date.now() - parsed));
		setStalled(remaining <= 0);
		if (remaining <= 0) return;
		const timer = window.setTimeout(() => setStalled(true), remaining);
		return () => window.clearTimeout(timer);
	}, [active, updatedAt, revision]);
	return stalled;
}

interface EndingProps {
	icon: LucideIcon;
	/** 出了问题，图标用警示色。 */
	bad?: boolean;
	text: string;
	action?: { label: string; onClick: () => void };
}

/** 没有写完时结尾的一条：为什么停在这里，以及接下来能做什么。 */
function Ending({ icon: Icon, bad = false, text, action }: EndingProps) {
	return (
		<div className="flex min-h-11.5 items-center gap-2.5 rounded-[17px] bg-(--chat-quote,var(--secondary)) py-1.25 ps-3.25 pe-1.25 text-sm">
			<Icon
				{...iconProps(
					18,
					cn("shrink-0", bad ? "text-destructive" : "text-muted-foreground"),
				)}
				aria-hidden
			/>
			<span role="status" className="min-w-0 flex-1 leading-[1.4] wrap-anywhere">
				{text}
			</span>
			{action && (
				<WaterButton size="sm" variant="soft" onClick={action.onClick}>
					{action.label}
				</WaterButton>
			)}
		</div>
	);
}

/** 太久没有更新，重新取一次。 */
function CutOff({ conversationID }: { conversationID: string }) {
	const qc = useQueryClient();
	return (
		<Ending
			icon={WifiOff}
			bad
			text="中间断线了，后面没收到"
			action={{
				label: "接着收",
				onClick: () =>
					void qc.invalidateQueries({ queryKey: chatKeys.messages(conversationID) }),
			}}
		/>
	);
}

/** 自动账号文字消息的内容与气泡外观。 */
export interface BotReplyMessageProps extends Pick<LakeBubbleProps, "themeId" | "first" | "tail"> {
	message: ChatMessage;
	viewerID: string;
	/** 私聊里不引用对方的话，也是在回应对方。 */
	direct?: boolean;
	emote?: ChatMessage["custom_emote"];
	onImage?: ChatMessageContentProps["onImage"];
	replyPreview?: ReactNode;
	/** 发送者名字，和过程、正文同在一个气泡里。 */
	sender?: ReactNode;
	/** 正文只有表情时的放大展示，代替气泡。 */
	standalone?: ReactNode;
}

/** 灵伴的文字消息：名字、过程、正文和来源同在一个气泡里，正文的展示规则和普通消息相同。 */
export function BotReplyMessage({
	message,
	viewerID,
	direct = false,
	emote,
	onImage,
	replyPreview,
	sender,
	standalone,
	...bubble
}: BotReplyMessageProps) {
	const reply = message.bot_reply;
	const active = isBotReplyActive(reply);
	const stalled = useStalled(reply, active);
	const live = active && !stalled;
	const steps = botSteps(reply, live);
	const [fromStart] = useState(() => isMessageJustArrived(message.id));
	const { text, fade, writing } = useStreamedText(message.content ?? "", live, fromStart);
	const failed = reply?.status === "failed";
	const unfinished = failed || stalled;
	const showProcess = steps.length > 0 || live;
	const actions = useMessageActions();
	const answered = useMessageAnswer(message.id);
	// 它在回应自己
	const mine = direct || message.reply_to?.sender.id === viewerID;
	const canStop = live && Boolean(reply?.stoppable) && (mine || Boolean(actions?.canStopAny));
	const answer = mine && actions?.answer;
	const say = (text: string) =>
		answer ? { label: text, onClick: () => answer(message, text) } : undefined;
	const process = (
		<ProcessPresence visible={showProcess}>
			<BotProcess
				message={message}
				steps={steps}
				live={live}
				// 刚开始时后端省略正文
				writing={Boolean(message.content)}
				canStop={canStop}
			/>
		</ProcessPresence>
	);
	const ending = !unfinished ? undefined : failed && reply.stopped_by_user ? (
		<Ending icon={CircleStop} text="停在这里了" action={say("接着做")} />
	) : failed ? (
		<Ending icon={X} bad text={reply.problem ?? "没有写完"} action={say("再试一次")} />
	) : (
		<CutOff conversationID={message.conversation_id} />
	);
	const settled = !live && !writing;
	return (
		<div
			data-testid="bot-reply"
			className="flex w-full min-w-0 max-w-full flex-col items-start gap-1.5 text-start"
		>
			{(!standalone || showProcess || unfinished) && (
				<LakeBubble mine={false} {...bubble}>
					{/* 有过程时宽度固定，内容变化不会让气泡忽宽忽窄 */}
					<div
						className={cn("max-w-full", (steps.length > 0 || reply?.picks) && "w-125")}
					>
						{sender}
						{!standalone && replyPreview}
						{process}
						{text && !standalone && (
							<div className={cn(showProcess && "mt-2")}>
								<ChatMessageContent
									content={text}
									fade={fade}
									emote={emote}
									mentions={message.mentions}
									onImage={onImage}
									variant="bot"
									viewerID={viewerID}
									// 还没写完的网址不去取预览
									separateLinkCards={
										live || writing
											? { links: [], linkOnly: false, displayContent: text }
											: undefined
									}
								/>
							</div>
						)}
						{settled && reply?.choices && (
							<AgentChoices
								choices={reply.choices}
								answered={answered}
								onAnswer={answer ? (text) => answer(message, text) : undefined}
							/>
						)}
						{settled && reply?.picks && (
							<AgentPicks
								message={message}
								picks={reply.picks}
								rise={fromStart}
								onAnswer={answer ? (text) => answer(message, text) : undefined}
							/>
						)}
						{live && reply?.approval && (
							<AgentApproval
								key={reply.approval.id}
								message={message}
								approval={reply.approval}
								mine={mine}
							/>
						)}
						{settled && message.content && (
							<BotSourceStack
								steps={steps}
								onOpen={
									actions
										? () => actions.openWork(message, { tab: "sources" })
										: undefined
								}
							/>
						)}
						{settled && (
							<ChangedFiles
								steps={steps}
								onOpen={
									actions
										? () => actions.openWork(message, { tab: "files" })
										: undefined
								}
							/>
						)}
						{ending ? (
							<div className="not-first:mt-2.5">{ending}</div>
						) : (
							<div role="status" className="sr-only">
								{live && "正在回复"}
							</div>
						)}
					</div>
				</LakeBubble>
			)}
			{standalone}
		</div>
	);
}

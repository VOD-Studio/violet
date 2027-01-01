import { useQueryClient } from "@tanstack/react-query";
import { iconProps, WaterOption } from "@violet/ui";
import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { chatKeys } from "../api/keys";
import { useStopBotReply } from "../api/message-tools";
import { useBotReply } from "../hooks/use-bot-reply";
import { useMessageActions, useMessageAnswer } from "../hooks/use-message-actions";
import { allBotSources, botDoing, formatStepDuration, summarizeBotSteps } from "../lib/bot-process";
import type { BotDecision, ChatMessage } from "../model/types";
import { useElapsedSeconds } from "./agent/Elapsed";
import { BotBrook } from "./BotBrook";
import { BotSiteStack } from "./BotSources";
import { BotTrail, Unfold } from "./BotTrail";

/** 换一句时旧的往上走、新的从下面上来，一行的高度不变。 */
function Rolling({ text, className }: { text: string; className?: string }) {
	const reduced = useReducedMotion();
	return (
		<span className={cn("relative block h-6 overflow-hidden leading-6", className)}>
			<AnimatePresence initial={false} mode="popLayout">
				<motion.span
					key={text}
					className="block truncate"
					initial={reduced ? false : { opacity: 0, y: 12 }}
					animate={{ opacity: 1, y: 0 }}
					exit={reduced ? undefined : { opacity: 0, y: -12 }}
					transition={{ type: "spring", stiffness: 420, damping: 38 }}
				>
					<span data-brook-text="">{text}</span>
				</motion.span>
			</AnimatePresence>
		</span>
	);
}

/** 用了多久，头两秒不写。 */
function Clock() {
	const seconds = useElapsedSeconds();
	return (
		<span
			aria-hidden="true"
			className="relative min-w-8.5 shrink-0 text-end text-[13px] tabular-nums"
		>
			{seconds >= 2 && formatStepDuration(seconds * 1000)}
		</span>
	);
}

function StopButton({ message }: { message: ChatMessage }) {
	const stop = useStopBotReply(message);
	return (
		<button
			type="button"
			aria-label="停下"
			disabled={stop.isPending || stop.isSuccess}
			onClick={() => stop.mutate()}
			className="group/stop relative grid size-9 shrink-0 place-items-center rounded-full after:absolute after:-inset-1 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-ring"
		>
			<span className="grid size-6.5 place-items-center rounded-full bg-(--lake-bubble)">
				<i className="size-2 rounded-[2px] bg-muted-foreground transition-colors group-enabled/stop:group-hover/stop:bg-(--lake-coral)" />
			</span>
		</button>
	);
}

interface ToggleProps {
	open: boolean;
	onToggle?: () => void;
	lineRef?: RefObject<HTMLButtonElement | null>;
	className?: string;
	children: ReactNode;
}

/** 点了看全部过程的那一段字；还没有过程时点不动。 */
function Toggle({ open, onToggle, lineRef, className, children }: ToggleProps) {
	return (
		<button
			ref={lineRef}
			type="button"
			aria-expanded={onToggle && open}
			disabled={!onToggle}
			onClick={onToggle}
			className={cn(
				"relative flex h-8 min-w-0 items-center gap-1.75 rounded-lg text-start transition-colors enabled:hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
				className,
			)}
		>
			{children}
		</button>
	);
}

/** 没有写完时：为什么停在这里，接下来能做什么。 */
function useEnding() {
	const qc = useQueryClient();
	const { message, reply, stalled, answer } = useBotReply();
	const say = (text: string) => answer && { label: text, onClick: () => answer(text) };
	if (stalled) {
		return {
			bad: true,
			text: "中间断线了，后面没收到",
			action: {
				label: "接着收",
				onClick: () =>
					void qc.invalidateQueries({
						queryKey: chatKeys.messages(message.conversation_id),
					}),
			},
		};
	}
	if (reply?.status !== "failed") return undefined;
	return reply.stopped_by_user
		? { bad: false, text: "停在这里了", action: say("接着做") }
		: { bad: true, text: reply.problem ?? "没有写完", action: say("再试一次") };
}

/** 一行字下面垫的一层淡底，没有边，只为了在背景上看得清。 */
const CALM =
	"absolute inset-x-2.5 inset-y-3 rounded-lg bg-(--lake-calm) shadow-[0_0_9px_9px_var(--lake-calm)]";

/** 气泡下面的一行：做的时候说正在做什么，做完说做过什么，点了看全部过程。 */
export function BotFoot() {
	const { message, reply, steps, live, mine, approval, open, toggle, lineRef } = useBotReply();
	const canStopAny = useMessageActions()?.canStopAny;
	const wordsRef = useRef<HTMLButtonElement>(null);
	const ending = useEnding();
	const doing = botDoing(steps, Boolean(message.content));
	const asker = message.reply_to?.sender.display_name;
	const label = approval ? (mine || !asker ? "等你点头" : `等 ${asker} 点头`) : doing.label;
	const sources = allBotSources(steps);
	const summary = live || !reply ? "" : summarizeBotSteps(steps, reply);
	const onToggle = steps.length > 0 ? toggle : undefined;
	return (
		<div ref={lineRef} data-chat-bot-foot="" className="relative mt-1 ml-11.5 min-w-0">
			<BotBrook
				kind={live ? (approval ? "wait" : doing.kind) : undefined}
				end={!ending ? "done" : ending.bad ? "fail" : "stop"}
				found={sources.length}
				line={wordsRef}
			/>
			{live ? (
				<div className="relative flex h-9 w-107.5 max-w-full items-center gap-1 pl-3 text-sm text-muted-foreground">
					<i
						aria-hidden="true"
						className="absolute inset-x-0 inset-y-0.75 rounded-full bg-linear-to-r from-(--lake-calm) to-transparent to-78%"
					/>
					<Toggle open={open} onToggle={onToggle} lineRef={wordsRef} className="flex-1">
						<Rolling
							text={label}
							className="shrink-0 font-semibold text-foreground [--brook-ink:var(--foreground)]"
						/>
						<BotSiteStack sources={sources} limit={4} latest />
						<Rolling
							text={approval ? "" : doing.text}
							className={cn(
								"min-w-0 flex-1 [--brook-ink:var(--muted-foreground)]",
								doing.code && "font-mono text-[12.5px]",
							)}
						/>
					</Toggle>
					<Clock />
					{reply?.stoppable && (mine || canStopAny) && <StopButton message={message} />}
					<span role="status" className="sr-only">
						正在回复
					</span>
				</div>
			) : (
				(summary || ending) && (
					<div className="relative flex min-h-8 w-fit max-w-full flex-wrap items-center gap-x-1 pl-3 text-[13px] text-muted-foreground tabular-nums">
						<i aria-hidden="true" className={CALM} />
						{ending && (
							<span className="relative flex min-h-8 min-w-0 items-center gap-2 text-sm text-foreground">
								<i
									aria-hidden="true"
									className={cn(
										"h-3.5 w-0.75 shrink-0 rounded-full",
										ending.bad ? "bg-(--lake-coral)" : "bg-muted-foreground",
									)}
								/>
								<span role="status" className="min-w-0 wrap-anywhere">
									{ending.text}
								</span>
								{ending.action && (
									<button
										type="button"
										onClick={ending.action.onClick}
										className="h-8 shrink-0 rounded-lg px-2 font-semibold text-(--lake-deep) focus-visible:outline-2 focus-visible:outline-ring"
									>
										{ending.action.label}
									</button>
								)}
							</span>
						)}
						{summary && (
							<Toggle open={open} onToggle={onToggle}>
								<BotSiteStack sources={sources} limit={3} />
								<span className="min-w-0 truncate">{summary}</span>
								<ChevronDown
									{...iconProps(
										16,
										cn(
											"-ml-0.75 shrink-0 transition-transform duration-250 motion-reduce:transition-none",
											open && "rotate-180",
										),
									)}
									aria-hidden
								/>
							</Toggle>
						)}
					</div>
				)
			)}
		</div>
	);
}

const DECISIONS: [BotDecision, string][] = [
	["reject", "不行"],
	["always", "这次对话都同意"],
	["once", "同意"],
];

/** 等人开口的几句话，摆在人的那一侧；只有它问的人看得到，答过就收起。 */
function BotOptions() {
	const { message, reply, live, writing, mine, answer, approval, decide, deciding } =
		useBotReply();
	const answered = useMessageAnswer(message.id);
	const [picked, setPicked] = useState(false);
	const side =
		"mt-2.25 flex justify-end gap-1.75 [--card:var(--lake-bubble)] [--primary:var(--lake-mine-to)] dark:[--primary-text:var(--foreground)]";
	if (approval && mine) {
		return (
			<div role="group" aria-label={approval.title} className={cn(side, "flex-wrap")}>
				{DECISIONS.map(([decision, label]) => (
					<WaterOption
						key={decision}
						emphasis={decision === "once"}
						disabled={deciding}
						onClick={() => decide(decision)}
					>
						{label}
					</WaterOption>
				))}
			</div>
		);
	}
	if (live || writing || !reply?.choices || !answer || picked || answered !== undefined) {
		return null;
	}
	return (
		<div role="group" aria-label="现成的回答" className={cn(side, "flex-col items-end")}>
			{reply.choices.map(({ title, detail }) => (
				<WaterOption
					key={title}
					onClick={() => {
						setPicked(true);
						answer(title);
					}}
				>
					{title}
					{detail && <small className="ms-2.25 text-[13px] font-normal">{detail}</small>}
				</WaterOption>
			))}
		</div>
	);
}

/** 那一行下面的东西：点开的过程，和等人按的几句话。 */
export function BotBelow() {
	const { message, steps, open, lineRef } = useBotReply();
	return (
		<>
			<div className="ml-11.5 min-w-0">
				<Unfold open={open} line={lineRef}>
					<BotTrail message={message} steps={steps} />
				</Unfold>
			</div>
			<BotOptions />
		</>
	);
}

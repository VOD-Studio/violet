import { formatDate } from "@shared/lib/date";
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
import type { BrookEnd } from "../lib/brook";
import type { BotDecision, BotStepAttachment, ChatMessage, ChatUser } from "../model/types";
import { useElapsedSeconds } from "./agent/Elapsed";
import { BotBrook } from "./BotBrook";
import { BotSiteStack } from "./BotSources";
import { BotTrail, Unfold } from "./BotTrail";
import { ChatAvatar } from "./ChatAvatar";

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

interface Ending {
	/** 水面怎么收场。 */
	water: BrookEnd;
	text: string;
	action?: { label: string; onClick: () => void };
}

const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" });

/** 额度什么时候恢复，例如「明天 08:00 恢复」；已经过了或不知道时为空。 */
function resetText(at: string | undefined, now = new Date()): string {
	const date = new Date(at ?? "");
	if (Number.isNaN(date.getTime()) || date <= now) return "";
	const tomorrow = new Date(now);
	tomorrow.setDate(now.getDate() + 1);
	const day =
		date.toDateString() === now.toDateString()
			? "今天"
			: date.toDateString() === tomorrow.toDateString()
				? "明天"
				: formatDate(date, "long-month-day");
	return `，${day} ${clock.format(date)} 恢复`;
}

/** 没有写完时：为什么停在这里，接下来能做什么。 */
function useEnding(): Ending | undefined {
	const qc = useQueryClient();
	const { message, reply, stalled, answer } = useBotReply();
	const say = (text: string) => answer && { label: text, onClick: () => answer(text) };
	if (stalled) {
		return {
			water: "dry",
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
	if (reply?.reason === "length") {
		return { water: "stop", text: "话没说完，到长度上限了", action: say("接着说") };
	}
	if (reply?.status !== "failed") return undefined;
	if (reply.stopped_by_user) {
		return { water: "stop", text: "停在这里了", action: say("接着做") };
	}
	switch (reply.reason) {
		case "approval":
			return { water: "late", text: "过了 10 分钟没人点头，没有做", action: say("再问一次") };
		case "model":
			return {
				water: "dry",
				text: "连不上它的模型，不是你的问题",
				action: say("再试一次"),
			};
		case "quota":
			return { water: "dry", text: `额度用完了${resetText(reply.resets_at)}` };
		default:
			return {
				water: "fail",
				text: reply.problem ?? "没有写完",
				action: say("再试一次"),
			};
	}
}

/** 露出来最多这么多张。 */
const SHOWN_THUMBS = 3;

/** 正在看的图片，缩成几张小图立在水面上。 */
function Seeing({ attachments }: { attachments: readonly BotStepAttachment[] }) {
	const findMessage = useMessageActions()?.findMessage;
	const pictures = attachments
		.filter(({ name }) => !name)
		.flatMap(({ message_id }) => findMessage?.(message_id)?.media ?? [])
		.filter(({ mime_type }) => mime_type.startsWith("image/"));
	return pictures
		.slice(0, SHOWN_THUMBS)
		.map(({ url, thumbnail }) => (
			<img
				key={url}
				data-brook-thumb=""
				alt=""
				src={thumbnail ?? url}
				className="h-7 w-10 shrink-0 rounded-[7px_7px_2px_2px] object-cover"
			/>
		));
}

/** 一行字下面垫的一层淡底，没有边，只为了在背景上看得清。 */
const CALM =
	"absolute inset-x-2.5 inset-y-3 rounded-lg bg-(--lake-calm) shadow-[0_0_9px_9px_var(--lake-calm)]";

export interface BotFootProps {
	/** 群里回的不是紧挨着的那条时，写明在回谁。 */
	asker?: ChatUser;
}

/** 气泡下面的一行：做的时候说正在做什么，做完说做过什么，点了看全部过程。 */
export function BotFoot({ asker }: BotFootProps) {
	const { message, reply, steps, live, mine, approval, deciding, open, toggle, lineRef } =
		useBotReply();
	const actions = useMessageActions();
	const wordsRef = useRef<HTMLButtonElement>(null);
	const ending = useEnding();
	const doing = botDoing(steps, Boolean(message.content));
	const decider =
		approval && !deciding
			? (approval.user_id && actions?.memberOf(approval.user_id)?.user) ||
				message.reply_to?.sender
			: undefined;
	const label = !approval
		? doing.label
		: deciding
			? "等你点头"
			: decider
				? `等 ${decider.display_name} 点头`
				: "等人点头";
	const sources = allBotSources(steps);
	const summary = live || !reply ? "" : summarizeBotSteps(steps, reply);
	const onToggle = steps.length > 0 ? toggle : undefined;
	return (
		<div ref={lineRef} data-chat-bot-foot="" className="relative mt-1 ml-11.5 min-w-0">
			<BotBrook
				kind={live ? (approval ? "wait" : doing.kind) : undefined}
				end={ending?.water ?? "done"}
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
						{!approval && <Seeing attachments={doing.attachments} />}
						{decider && (
							<span data-brook-thumb="" className="shrink-0">
								<ChatAvatar
									user={decider}
									linked={false}
									className="size-6 text-xs"
								/>
							</span>
						)}
						{!approval && <BotSiteStack sources={sources} limit={4} latest />}
						<Rolling
							text={approval ? (deciding ? "" : approval.title) : doing.text}
							className={cn(
								"min-w-0 flex-1 [--brook-ink:var(--muted-foreground)]",
								!approval && doing.code && "font-mono text-[12.5px]",
							)}
						/>
					</Toggle>
					{asker && (
						<span title={`回 ${asker.display_name}`} className="relative shrink-0">
							<ChatAvatar
								user={asker}
								linked={false}
								className="size-5.5 text-[11px]"
							/>
						</span>
					)}
					<Clock />
					{reply?.stoppable && (mine || actions?.canStopAny) && (
						<StopButton message={message} />
					)}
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
										ending.water === "fail"
											? "bg-(--lake-coral)"
											: "bg-muted-foreground",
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
								<span
									className={cn(
										"flex min-w-0 items-center gap-1.75",
										// 结束的那句话更要紧，窄屏上过程只留箭头
										ending && "max-md:sr-only",
									)}
								>
									<BotSiteStack sources={sources} limit={3} />
									<span className="min-w-0 truncate">{summary}</span>
								</span>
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
	const { message, reply, live, writing, answer, approval, decide, deciding, sending } =
		useBotReply();
	const answered = useMessageAnswer(message.id);
	const [picked, setPicked] = useState(false);
	const side =
		"mt-2.25 flex justify-end gap-1.75 [--card:var(--lake-bubble)] [--primary:var(--lake-mine-to)] dark:[--primary-text:var(--foreground)]";
	if (approval && deciding) {
		return (
			<div role="group" aria-label={approval.title} className={cn(side, "flex-wrap")}>
				{DECISIONS.map(([decision, label]) => (
					<WaterOption
						key={decision}
						emphasis={decision === "once"}
						disabled={sending}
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

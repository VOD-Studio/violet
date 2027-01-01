import {
	createContext,
	type ReactNode,
	type RefObject,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useDecideBotApproval } from "../api/message-tools";
import { type BotStep, botSteps, isBotReplyActive } from "../lib/bot-process";
import { isMessageJustArrived } from "../model/chat-live-replies";
import type { BotApproval, BotDecision, BotReply, ChatMessage } from "../model/types";
import { useMessageActions } from "./use-message-actions";
import { useStreamedText } from "./use-streamed-text";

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

/** 一条灵伴回复眼下的样子，气泡、下面那一行和人这一侧的按钮共用。 */
export interface BotReplyState {
	message: ChatMessage;
	reply?: BotReply;
	steps: BotStep[];
	/** 还在生成，也没有断线。 */
	live: boolean;
	/** 太久没有更新。 */
	stalled: boolean;
	/** 已经写出来的正文。 */
	text: string;
	fade: readonly number[];
	/** 正文还在一个字一个字地出现。 */
	writing: boolean;
	/** 刚刚到达，不是翻历史看到的。 */
	fresh: boolean;
	/** 它在回应当前的人。 */
	mine: boolean;
	/** 以自己的身份引用它回一句，不能回时省略。 */
	answer?: (text: string) => void;
	/** 等着点头的事，决定送到后就没有了。 */
	approval?: BotApproval;
	decide: (decision: BotDecision) => void;
	deciding: boolean;
	/** 过程有没有点开。 */
	open: boolean;
	toggle: () => void;
	/** 气泡下面那一行，展开时它留在原处。 */
	lineRef: RefObject<HTMLDivElement | null>;
}

/** 展开或收起用时，期间那一行留在原处，毫秒。 */
const UNFOLD_MS = 600;

/** 过程的开合。没点过之前跟着后台的思考设置走。 */
function useTrail(reply: BotReply | undefined, steps: BotStep[]) {
	const hold = useMessageActions()?.hold;
	const lineRef = useRef<HTMLDivElement>(null);
	const [chosen, setChosen] = useState<boolean>();
	const open =
		chosen ??
		(Boolean(reply?.thinking_default_expanded) &&
			steps.some((step) => step.kind === "think" && Boolean(step.text)));
	const release = useRef<() => void>(undefined);
	useEffect(() => () => release.current?.(), []);
	const toggle = () => {
		const article = lineRef.current?.closest("article");
		release.current?.();
		if (article && hold) {
			const letGo = hold(article);
			const timer = window.setTimeout(() => release.current?.(), UNFOLD_MS);
			release.current = () => {
				window.clearTimeout(timer);
				release.current = undefined;
				letGo();
			};
		}
		setChosen(!open);
	};
	return { open, toggle, lineRef };
}

const BotReplyContext = createContext<BotReplyState | null>(null);

export interface BotReplyProviderProps {
	message: ChatMessage;
	viewerID: string;
	/** 私聊里不引用对方的话，也是在回应对方。 */
	direct: boolean;
	children: ReactNode;
}

export function BotReplyProvider({ message, viewerID, direct, children }: BotReplyProviderProps) {
	const reply = message.bot_reply;
	const active = isBotReplyActive(reply);
	const stalled = useStalled(reply, active);
	const live = active && !stalled;
	const steps = useMemo(() => botSteps(reply, live), [reply, live]);
	const [fresh] = useState(() => isMessageJustArrived(message.id));
	const { text, fade, writing } = useStreamedText(message.content ?? "", live, fresh);
	const mine = direct || message.reply_to?.sender.id === viewerID;
	const send = useMessageActions()?.answer;
	const approval = live ? reply?.approval : undefined;
	const { mutate, isPending } = useDecideBotApproval(message, approval?.id ?? "");
	const [decided, setDecided] = useState<string>();
	const trail = useTrail(reply, steps);
	const state: BotReplyState = {
		message,
		reply,
		steps,
		live,
		stalled,
		text,
		fade,
		writing,
		fresh,
		mine,
		answer: mine && send ? (text) => send(message, text) : undefined,
		approval: approval?.id === decided ? undefined : approval,
		decide: (decision) => mutate(decision, { onSuccess: () => setDecided(approval?.id) }),
		deciding: isPending,
		...trail,
	};
	return <BotReplyContext value={state}>{children}</BotReplyContext>;
}

export function useBotReply(): BotReplyState {
	const state = useContext(BotReplyContext);
	if (!state) throw new Error("useBotReply 要放在 BotReplyProvider 里");
	return state;
}

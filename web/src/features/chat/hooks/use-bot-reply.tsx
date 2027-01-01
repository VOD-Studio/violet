import {
	createContext,
	type ReactNode,
	type RefObject,
	useCallback,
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
/** 等人点头时没有更新，到期以后再留这么久给它收尾。 */
const AFTER_EXPIRY_MS = 30_000;

/** 一条回复再没有动静的话，到什么时候算断了，毫秒时间戳。 */
export function replyDeadline(reply: BotReply | undefined): number {
	const quiet = Date.parse(reply?.updated_at ?? "") + STALLED_AFTER_MS;
	const expiry = Date.parse(reply?.approval?.expires_at ?? "") + AFTER_EXPIRY_MS;
	return Math.max(quiet || 0, expiry || 0);
}

function useStalled(reply: BotReply | undefined, active: boolean): boolean {
	const updatedAt = reply?.updated_at;
	const expiresAt = reply?.approval?.expires_at;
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
		const quiet =
			advanced || Number.isNaN(parsed)
				? STALLED_AFTER_MS
				: Math.min(STALLED_AFTER_MS, STALLED_AFTER_MS - (Date.now() - parsed));
		const waiting = expiresAt ? Date.parse(expiresAt) - Date.now() + AFTER_EXPIRY_MS : 0;
		const remaining = Math.max(quiet, waiting || 0);
		setStalled(remaining <= 0);
		if (remaining <= 0) return;
		const timer = window.setTimeout(() => setStalled(true), remaining);
		return () => window.clearTimeout(timer);
	}, [active, updatedAt, revision, expiresAt]);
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
	/** 由当前的人点头。 */
	deciding: boolean;
	decide: (decision: BotDecision) => void;
	/** 决定正在送。 */
	sending: boolean;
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
	const toggle = useCallback(() => {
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
	}, [hold, open]);
	return { open, toggle, lineRef };
}

const BotReplyContext = createContext<BotReplyState | null>(null);

/** 已经写出来的正文。写的时候每帧都在变，单独放，只有正文跟着重画。 */
export interface BotReplyText {
	text: string;
	/** 末尾还没完全显出来的几段，从淡到浓。 */
	fade: readonly number[];
}

const BotReplyTextContext = createContext<BotReplyText>({ text: "", fade: [] });

export const useBotReplyText = () => useContext(BotReplyTextContext);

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
	const pending = live ? reply?.approval : undefined;
	const { mutate, isPending } = useDecideBotApproval(message, pending?.id ?? "");
	const [decided, setDecided] = useState<string>();
	const approval = pending?.id === decided ? undefined : pending;
	const { open, toggle, lineRef } = useTrail(reply, steps);
	const state = useMemo<BotReplyState>(
		() => ({
			message,
			reply,
			steps,
			live,
			stalled,
			writing,
			fresh,
			mine,
			answer: mine && send ? (text) => send(message, text) : undefined,
			approval,
			deciding: Boolean(
				approval && (approval.user_id ? approval.user_id === viewerID : mine),
			),
			decide: (decision) => mutate(decision, { onSuccess: () => setDecided(approval?.id) }),
			sending: isPending,
			open,
			toggle,
			lineRef,
		}),
		[
			message,
			reply,
			steps,
			live,
			stalled,
			writing,
			fresh,
			mine,
			send,
			approval,
			viewerID,
			mutate,
			isPending,
			open,
			toggle,
			lineRef,
		],
	);
	const written = useMemo(() => ({ text, fade }), [text, fade]);
	return (
		<BotReplyContext value={state}>
			<BotReplyTextContext value={written}>{children}</BotReplyTextContext>
		</BotReplyContext>
	);
}

export function useBotReply(): BotReplyState {
	const state = useContext(BotReplyContext);
	if (!state) throw new Error("useBotReply 要放在 BotReplyProvider 里");
	return state;
}

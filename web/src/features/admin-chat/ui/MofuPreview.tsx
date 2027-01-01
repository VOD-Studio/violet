import type { BotReply, BotToolCall, ChatMessage, ChatUser } from "@features/chat/model/types";
import { ConversationTimeline } from "@features/chat/ui/ConversationTimeline";
import { LAKE_TINT_ROOT } from "@features/chat/ui/lake/lake-tint";
import { MessageBubble } from "@features/chat/ui/MessageBubble";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { useEffect, useMemo, useState } from "react";

const ME: ChatUser = { id: "sample-me", username: "me", display_name: "我", avatar_url: "" };
const NO_EMOTES = {};
const noop = () => {};

export interface MofuPreviewProps {
	name: string;
	avatarURL: string;
	/** 关掉参与聊天时变淡，说明它在休息。 */
	enabled: boolean;
	showThinking: boolean;
	expandThinking: boolean;
}

const ANSWER = "7 点 20 出门就来得及，雾一般 8 点半左右散。";
const THOUGHT = "周六要早到，先看雾几点散，再倒推出门的时间。";
/** 每一步停多久，毫秒：想、看文章、写。 */
const STEPS_MS = [2600, 2200];
/** 每隔这么久多写两个字，毫秒。 */
const WRITE_MS = 90;

/** 从头放一遍走到了哪：还在想、在看文章，或者写了几个字。 */
type Stage = "think" | "read" | number;

/** 把一次回复从头放到尾；没在放时停在写完的样子。 */
function useReplay() {
	const [stage, setStage] = useState<Stage>();
	const [round, setRound] = useState(0);
	useEffect(() => {
		if (stage === undefined) return;
		const next: Stage | undefined =
			stage === "think"
				? "read"
				: stage === "read"
					? 2
					: stage < ANSWER.length
						? stage + 2
						: undefined;
		const wait = stage === "think" ? STEPS_MS[0] : stage === "read" ? STEPS_MS[1] : WRITE_MS;
		const timer = window.setTimeout(() => setStage(next), wait);
		return () => window.clearTimeout(timer);
	}, [stage]);
	return {
		stage,
		round,
		play: () => {
			setRound((value) => value + 1);
			setStage("think");
		},
	};
}

function sampleReply(
	stage: Stage | undefined,
	updatedAt: string,
	showThinking: boolean,
	expandThinking: boolean,
): BotReply {
	const thinking = stage === "think";
	const reading = stage === "read";
	const think: BotToolCall = {
		id: "think",
		kind: "think",
		name: "想了想",
		text: THOUGHT,
		status: thinking ? "running" : "completed",
		duration_ms: thinking ? undefined : 4000,
	};
	const post: BotToolCall = {
		id: "post",
		name: "看站内文章",
		icon: "read",
		detail: "《湖边路线》",
		status: reading ? "running" : "completed",
		duration_ms: reading ? undefined : 2000,
	};
	return {
		status: stage === undefined ? "completed" : thinking ? "thinking" : "streaming",
		revision: 1,
		updated_at: updatedAt,
		thinking_default_expanded: expandThinking,
		tool_calls: [...(showThinking ? [think] : []), ...(thinking ? [] : [post])],
	};
}

/** 用聊天里真正的气泡显示别人看到的回复，左边一改就变，也能从头放一遍。 */
export function MofuPreview({
	name,
	avatarURL,
	enabled,
	showThinking,
	expandThinking,
}: MofuPreviewProps) {
	const { stage, round, play } = useReplay();
	const messages = useMemo((): ChatMessage[] => {
		const now = Date.now();
		const base = {
			conversation_id: "sample",
			type: "text" as const,
			reactions: [],
			is_deleted: false,
		};
		const at = new Date(now).toISOString();
		return [
			{
				...base,
				id: "sample-ask",
				sender: ME,
				content: "周六几点出门合适",
				created_at: new Date(now - 60_000).toISOString(),
			},
			{
				...base,
				id: `sample-reply-${round}`,
				sender: {
					id: "sample-mofu",
					username: "mofu",
					display_name: name || "Mofu",
					avatar_url: avatarURL,
					is_bot: true,
				},
				content:
					stage === undefined
						? ANSWER
						: typeof stage === "number"
							? ANSWER.slice(0, stage)
							: "",
				created_at: at,
				bot_reply: sampleReply(stage, at, showThinking, expandThinking),
			},
		];
	}, [name, avatarURL, showThinking, expandThinking, stage, round]);
	return (
		<section
			aria-label="大家看到的回复"
			className="relative overflow-hidden rounded-[30px] bg-[color-mix(in_srgb,var(--card)_26%,var(--lake))] px-4.5 pt-4.5 pb-5.5"
		>
			<div className="flex items-center justify-between px-1 pb-1.75">
				<h2 className="text-sm font-semibold">大家看到的回复</h2>
				<WaterButton
					variant="ghost"
					size="sm"
					disabled={stage !== undefined}
					onClick={play}
				>
					从头放一遍
				</WaterButton>
			</div>
			<div
				{...{ [LAKE_TINT_ROOT]: "" }}
				className={cn("transition-opacity duration-200", !enabled && "opacity-42")}
			>
				<div data-chat-timeline="">
					<ConversationTimeline
						messages={messages}
						currentUserID={ME.id}
						renderMessage={(message, place) => (
							<MessageBubble
								message={message}
								currentUserID={ME.id}
								conversationKind="room"
								emoteMap={NO_EMOTES}
								showSender={place.first}
								lastInGroup={place.last}
								startsBlock={place.startsBlock}
								showSenderName
								readOnly
								animateIn={false}
								highlighted={false}
								onImage={noop}
								onImages={noop}
								onVideo={noop}
								registerMessageNode={noop}
							/>
						)}
					/>
				</div>
			</div>
			{!enabled && (
				<p className="animate-in pt-3 text-center text-sm text-muted-foreground fade-in motion-reduce:animate-none">
					{name || "Mofu"} 在休息，新的消息不会回
				</p>
			)}
		</section>
	);
}

import type { ChatMessage, ChatUser } from "@features/chat/model/types";
import { ConversationTimeline } from "@features/chat/ui/ConversationTimeline";
import { LAKE_TINT_ROOT } from "@features/chat/ui/lake/lake-tint";
import { MessageBubble } from "@features/chat/ui/MessageBubble";
import { cn } from "cn";
import { useMemo } from "react";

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

/** 用聊天里真正的气泡显示别人看到的回复，左边一改就变。 */
export function MofuPreview({
	name,
	avatarURL,
	enabled,
	showThinking,
	expandThinking,
}: MofuPreviewProps) {
	const messages = useMemo((): ChatMessage[] => {
		const now = Date.now();
		const base = { conversation_id: "sample", type: "text", reactions: [], is_deleted: false };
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
				id: "sample-reply",
				sender: {
					id: "sample-mofu",
					username: "mofu",
					display_name: name || "Mofu",
					avatar_url: avatarURL,
					is_bot: true,
				},
				content: "7 点 20 出门就来得及，雾一般 8 点半左右散。",
				created_at: new Date(now).toISOString(),
				bot_reply: {
					status: "completed",
					revision: 1,
					updated_at: new Date(now).toISOString(),
					thinking_default_expanded: expandThinking,
					tool_calls: [
						showThinking && {
							id: "think",
							kind: "think",
							name: "想了想",
							text: "周六要早到，先看雾几点散，再倒推出门的时间。",
							status: "completed",
							duration_ms: 4000,
						},
						{
							id: "post",
							name: "看站内文章",
							icon: "post",
							detail: "《湖边路线》",
							status: "completed",
							duration_ms: 2000,
						},
					].filter(Boolean),
				},
			},
		] as ChatMessage[];
	}, [name, avatarURL, showThinking, expandThinking]);
	return (
		<section
			aria-label="大家看到的回复"
			className="relative overflow-hidden rounded-[30px] bg-[color-mix(in_srgb,var(--card)_26%,var(--lake))] px-4.5 pt-4.5 pb-5.5"
		>
			<h2 className="px-1 pb-1.75 text-sm font-semibold">大家看到的回复</h2>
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

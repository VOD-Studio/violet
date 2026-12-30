import { useMemo } from "react";
import type { ChatMessage, ChatUser } from "../../model/types";
import { ConversationTimeline } from "../ConversationTimeline";
import { LAKE_TINT_ROOT } from "../lake/lake-tint";
import { MessageBubble } from "../MessageBubble";

const FRIEND: ChatUser = {
	id: "sample-friend",
	username: "lin",
	display_name: "小林",
	avatar_url: "",
};

const NO_EMOTES = {};
const noop = () => {};

/** 没开着会话时，换外观用这几句话看效果。 */
export function AppearanceSample({ user }: { user: ChatUser }) {
	const messages = useMemo(() => {
		const now = Date.now();
		const say = (index: number, sender: ChatUser, content: string): ChatMessage => ({
			id: `sample-${index}`,
			conversation_id: "sample",
			sender,
			type: "text",
			content,
			reactions: [],
			is_deleted: false,
			created_at: new Date(now + index).toISOString(),
		});
		return [
			say(0, FRIEND, "新外观好看吗"),
			say(1, user, "刚换的"),
			say(2, user, "你也去挑一个"),
		];
	}, [user]);
	return (
		<div
			inert
			aria-hidden="true"
			{...{ [LAKE_TINT_ROOT]: "" }}
			className="flex h-full flex-1 flex-col justify-center px-6"
		>
			<div data-chat-timeline="" className="mx-auto w-full max-w-105">
				<ConversationTimeline
					messages={messages}
					currentUserID={user.id}
					renderMessage={(message, place) => (
						<MessageBubble
							message={message}
							currentUserID={user.id}
							conversationKind="direct"
							emoteMap={NO_EMOTES}
							showSender={place.first}
							lastInGroup={place.last}
							startsBlock={place.startsBlock}
							showSenderName={false}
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
	);
}

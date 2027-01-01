import { useAnswerNext } from "../api/message-tools";
import type { ChatMessage } from "../model/types";

/** 自己的消息在排队：灵伴答完手上的才回，也可以让它先回这条。 */
export function Queued({ message }: { message: ChatMessage }) {
	const next = useAnswerNext(message);
	return (
		<p className="flex w-full items-center justify-end gap-0.5 text-[13px] text-muted-foreground">
			答完上一条就回这条
			<button
				type="button"
				disabled={next.isPending || next.isSuccess}
				onClick={() => next.mutate()}
				className="h-8 rounded-lg px-2 font-semibold text-(--lake-deep) disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-ring"
			>
				先回这条
			</button>
		</p>
	);
}

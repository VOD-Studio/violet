/** 没选会话、消息加载中与还没有消息时的样子。 */

import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import type { ReactNode } from "react";
import { WaterDots } from "./lake/WaterDots";

export function EmptyConversation({ onCreate }: { onCreate: () => void }) {
	return (
		<div className="flex flex-1 flex-col items-center justify-center gap-1.5 p-8 pr-[calc(2rem+var(--chat-side,0px))] text-center">
			<h2 className="text-xl font-bold text-foreground">选一个会话，接着聊</h2>
			<p className="text-muted-foreground">或者找个新的人</p>
			<WaterButton variant="soft" onClick={onCreate} className="mt-3">
				发起聊天
			</WaterButton>
		</div>
	);
}

/** 整块区域在等数据：三滴水加一句说明。 */
export function ChatWaiting({ children }: { children: ReactNode }) {
	return (
		<div
			role="status"
			className="flex flex-1 items-center justify-center gap-2.5 text-sm text-muted-foreground"
		>
			<WaterDots />
			<span>{children}</span>
		</div>
	);
}

/** 占位气泡在哪一边、占多宽，百分比。 */
const PLACEHOLDERS = [
	{ mine: false, width: 46 },
	{ mine: false, width: 30 },
	{ mine: true, width: 38 },
	{ mine: false, width: 58 },
	{ mine: true, width: 24 },
	{ mine: true, width: 44 },
	{ mine: false, width: 40 },
] as const;

export function MessageSkeleton() {
	return (
		<div role="status" aria-label="正在加载消息" className="grid gap-3.5 pt-5">
			{PLACEHOLDERS.map(({ mine, width }, index) => (
				<div
					className={cn(
						"h-11 animate-pulse rounded-[18px] motion-reduce:animate-none",
						mine
							? "justify-self-end rounded-br-[5px] bg-(--lake-mine-to)/30"
							: "ml-11.5 rounded-bl-[5px] bg-(--lake-bubble)/75",
					)}
					style={{ width: `${width}%`, animationDelay: `${index * -150}ms` }}
					key={width}
				/>
			))}
		</div>
	);
}

export function MessageEmpty({ avatar, title }: { avatar?: ReactNode; title: string }) {
	return (
		<div className="grid justify-items-center gap-3 px-6 pb-[20vh] text-center text-muted-foreground">
			{avatar}
			<b className="font-semibold">{title}</b>
		</div>
	);
}

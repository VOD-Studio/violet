import { cn } from "cn";
import type { ReactNode } from "react";
import styles from "./LakeBubble.module.css";
import { lakeTintRef } from "./lake-tint";

/** 默认气泡：没有描边，圆角 18，组内最后一条靠发送者的一角收小。 */
export interface LakeBubbleProps {
	mine: boolean;
	children: ReactNode;
	/** 组内最后一条，且下面没有挂回应。 */
	tail?: boolean;
	/** 里面主要是图片、视频，或只有卡片。 */
	fill?: "media" | "cards";
}

export function LakeBubble({ mine, children, tail = true, fill }: LakeBubbleProps) {
	return (
		<div
			className={cn("has-[.v-code-block]:w-full", styles.bubble, mine && styles.mine)}
			data-chat-bubble=""
			data-chat-bubble-theme="lake"
			data-side={mine ? "outgoing" : "incoming"}
			data-fill={fill}
			data-tail={tail}
		>
			{children}
		</div>
	);
}

/**
 * 一组消息的水形：每个气泡的底和它们之间的水颈是同一块，垫在文字后面。
 *
 * @remarks 直接放进消息组里，形状由 `createTimelineMotion` 逐帧画；没有它时气泡自己带底色。
 */
export function BubbleSkin({ mine }: { mine: boolean }) {
	return (
		<div
			ref={mine ? lakeTintRef : undefined}
			aria-hidden="true"
			data-chat-bubble-skin=""
			className={cn(styles.skin, mine && styles.mine)}
		/>
	);
}

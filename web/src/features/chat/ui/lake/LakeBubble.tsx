import { cn } from "cn";
import type { ReactNode } from "react";
import { bubbleTint } from "../../lib/bubble-tint";
import { BUBBLE_BY_ID } from "../../model/appearance-catalog";
import { DecorativeImage } from "../appearance/DecorativeImage";
import styles from "./LakeBubble.module.css";
import { lakeTintRef } from "./lake-tint";

/** 装一条消息内容的气泡：没有描边，圆角 18，组内最后一条靠发送者的一角收小。 */
export interface LakeBubbleProps {
	/** 收发方向决定底色与收角的一侧。 */
	mine: boolean;
	children: ReactNode;
	/** 发送者选的气泡；空串或不认识的 ID 是默认的湖水。 */
	themeId?: string;
	/** 组内第一条，角饰落在它的外角上。 */
	first?: boolean;
	/** 组内最后一条，且下面没有挂回应。 */
	tail?: boolean;
	/** 里面主要是图片、视频，或只有卡片时收窄四边的留白。 */
	fill?: "media" | "cards";
}

export function LakeBubble({
	mine,
	children,
	themeId = "",
	first = true,
	tail = true,
	fill,
}: LakeBubbleProps) {
	const ornament = first ? BUBBLE_BY_ID.get(themeId)?.ornament : undefined;
	return (
		<div
			className={cn("has-[.v-code-block]:w-full", styles.bubble, mine && styles.mine)}
			style={bubbleTint(themeId, mine)}
			data-chat-bubble=""
			data-chat-bubble-theme={themeId || "lake"}
			data-side={mine ? "outgoing" : "incoming"}
			data-fill={fill}
			data-tail={tail}
		>
			<div className="min-w-0 w-full">{children}</div>
			{ornament && <DecorativeImage src={ornament} className={styles.ornament} />}
		</div>
	);
}

/**
 * 一组消息的水形：每个气泡的底和它们之间的水颈是同一块，垫在文字后面。
 *
 * @remarks 直接放进消息组里，形状由 `createTimelineMotion` 逐帧画；没有它时气泡自己带底色。
 */
export function BubbleSkin({ mine, themeId }: { mine: boolean; themeId: string }) {
	return (
		<div
			ref={mine ? lakeTintRef : undefined}
			aria-hidden="true"
			data-chat-bubble-skin=""
			style={bubbleTint(themeId, mine)}
			className={cn(styles.skin, mine && styles.mine)}
		/>
	);
}

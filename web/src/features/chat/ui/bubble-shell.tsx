/** 消息气泡与气泡外的时间。 */
import { formatDateTime, formatTime } from "@shared/lib/date";
import { cn } from "cn";
import type { ReactNode } from "react";
import { BUBBLE_BY_ID } from "../model/appearance-catalog";
import { AppearanceBubbleSurface } from "./appearance/AppearanceBubbleSurface";
import { BasicBubbleSurface, isBasicBubbleTheme } from "./appearance/BasicBubbleSurface";
import { LakeBubble, type LakeBubbleProps } from "./lake/LakeBubble";

/**
 * 消息气泡容器。没有选过气泡外观时用聊天的默认气泡，选过的照旧显示。
 *
 * @remarks 内容通过 wrap-anywhere 参与最小宽度计算，长代码在块内横向滚动。
 * 代码块与富卡片的可用宽度由 MessageBubble 的消息列和正文共同提供。
 */
export interface BubbleShellProps {
	/** 收发方向决定底色与收角的一侧。 */
	mine: boolean;
	children: ReactNode;
	/** 空串为默认气泡；未知或下架 ID 退回默认气泡。 */
	themeId?: string;
	/** 首尾位置决定靠发送者一侧的圆角。 */
	firstInGroup?: boolean;
	lastInGroup?: boolean;
	/** 下面挂着回应，默认气泡的那一角不再收小。 */
	hung?: boolean;
	/** 默认气泡里装的是图片或卡片时收窄四边的留白。 */
	fill?: LakeBubbleProps["fill"];
}

export function BubbleShell({
	mine,
	children,
	themeId = "",
	firstInGroup = true,
	lastInGroup = true,
	hung = false,
	fill,
}: BubbleShellProps) {
	const theme = BUBBLE_BY_ID.get(themeId);
	const body = <div className="min-w-0 w-full">{children}</div>;
	if (themeId !== "" && isBasicBubbleTheme(themeId)) {
		return (
			<BasicBubbleSurface
				themeId={themeId}
				mine={mine}
				firstInGroup={firstInGroup}
				lastInGroup={lastInGroup}
			>
				{body}
			</BasicBubbleSurface>
		);
	}
	if (theme) {
		return (
			<AppearanceBubbleSurface theme={theme} mine={mine}>
				{body}
			</AppearanceBubbleSurface>
		);
	}
	return (
		<LakeBubble mine={mine} fill={fill} tail={lastInGroup && !hung}>
			{body}
		</LakeBubble>
	);
}

/** 发送时间，完整日期通过原生提示提供。 */
export function BubbleTimestamp({ time, className }: { time: string; className?: string }) {
	return (
		<time
			className={cn("text-xs leading-4 tabular-nums text-muted-foreground", className)}
			dateTime={time}
			title={formatDateTime(time, "long-minute")}
		>
			{formatTime(time)}
		</time>
	);
}

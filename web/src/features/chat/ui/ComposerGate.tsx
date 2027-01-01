import { iconProps } from "@violet/ui";
import type { LucideIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { formatSilenceUntil } from "./UserSiteBadges";

/** 输入栏浮在消息上面的位置，不能发言时的说明也放在同一处；两边空出来的地方照样能滚动消息。 */
export const COMPOSER_DOCK =
	// 单独成层，合成顺序不受下面正在播的视频影响。用 opacity 不影响里面固定定位的浮层
	"pointer-events-none absolute right-(--chat-side,0px) bottom-0 left-0 z-8 will-change-[opacity] *:pointer-events-auto px-2.5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-(--chat-gutter) md:pb-5.5";

/** 不能发言时，输入栏的位置结成一条冰，写明原因。 */
export function ComposerGate({
	icon: Icon,
	title,
	detail,
	action,
}: {
	icon: LucideIcon;
	title: ReactNode;
	detail: ReactNode;
	/** 右边的按钮，例如加入频道。 */
	action?: ReactNode;
}) {
	return (
		<div data-chat-composer="" className={COMPOSER_DOCK}>
			<div
				role="status"
				className="mx-auto flex min-h-14.5 w-full max-w-205 items-center gap-3 rounded-[29px] bg-(--lake-ice) py-2.25 ps-3 pe-3.5 leading-snug"
			>
				<span
					aria-hidden="true"
					className="grid size-9.5 shrink-0 place-items-center rounded-full bg-card text-muted-foreground"
				>
					<Icon {...iconProps(20)} />
				</span>
				<div className="min-w-0 flex-1 wrap-break-word">
					<p className="font-semibold">{title}</p>
					<p className="text-[13px] tabular-nums text-muted-foreground">{detail}</p>
				</div>
				{action}
			</div>
		</div>
	);
}

const HOUR = 3_600_000;

/** 一小时以内写到秒，再久的只写大致时间。 */
function timeLeft(ms: number) {
	const seconds = Math.max(0, Math.ceil(ms / 1000));
	if (seconds < 60) return `${seconds} 秒`;
	if (seconds < 3600)
		return `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, "0")} 秒`;
	return seconds < 86_400
		? `${Math.round(seconds / 3600)} 小时`
		: `${Math.round(seconds / 86_400)} 天`;
}

/** 离解除禁言还有多久，一小时以内逐秒倒数。读屏只念一次大致时间。 */
export function SilenceCountdown({ until }: { until: string }) {
	const deadline = Date.parse(until);
	const [now, setNow] = useState(() => Date.now());
	const remaining = deadline - now;
	const ticking = remaining > 0 && remaining < HOUR;
	// 更久时每分钟看一次，好在进入最后一小时时开始倒数
	const interval = ticking ? 1000 : remaining > 0 ? 60_000 : 0;
	useEffect(() => {
		if (!interval) return;
		const timer = window.setInterval(() => setNow(Date.now()), interval);
		return () => window.clearInterval(timer);
	}, [interval]);
	const [summary] = useState(() => `${formatSilenceUntil(until)}解除`);
	return (
		<>
			<span className="sr-only">{summary}</span>
			<span aria-hidden="true" className="tabular-nums">
				还剩 {timeLeft(remaining)}
			</span>
		</>
	);
}

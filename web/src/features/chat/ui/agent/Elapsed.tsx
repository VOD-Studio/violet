import { cn } from "cn";
import { useEffect, useState } from "react";
import { formatStepDuration } from "../../lib/bot-process";

/** 很快做完的事不显示用时，免得数字一闪而过。 */
const SHOWN_AFTER_S = 3;

/** 从出现在页面上算起过了多少秒。 */
export function useElapsedSeconds(): number {
	const [seconds, setSeconds] = useState(0);
	useEffect(() => {
		const started = performance.now();
		const timer = window.setInterval(
			() => setSeconds(Math.round((performance.now() - started) / 1000)),
			1000,
		);
		return () => window.clearInterval(timer);
	}, []);
	return seconds;
}

/** 正在做的事已经用了多久，每秒走一下；读屏不逐秒播报。 */
export function Elapsed({ className }: { className?: string }) {
	const seconds = useElapsedSeconds();
	if (seconds < SHOWN_AFTER_S) return null;
	return (
		<span aria-hidden="true" className={cn("shrink-0 text-xs tabular-nums", className)}>
			{formatStepDuration(seconds * 1000)}
		</span>
	);
}

import { useEffect, useState } from "react";

/** 离 `until`（毫秒时间戳）还有几秒，逐秒更新，到点后是 0。 */
export function useSecondsLeft(until: number): number {
	const [now, setNow] = useState(() => Date.now());
	const waiting = until > now;
	useEffect(() => {
		setNow(Date.now());
		if (until <= Date.now()) return;
		const timer = window.setInterval(() => {
			setNow(Date.now());
			if (until <= Date.now()) window.clearInterval(timer);
		}, 1000);
		return () => window.clearInterval(timer);
	}, [until]);
	return waiting ? Math.ceil((until - now) / 1000) : 0;
}

import { prefersReducedMotion, springTo } from "@shared/lib/spring";

/** 图钉往上抛起来的高度。 */
const ARC = 46;

/**
 * 图钉从消息飞到标题栏，快到时调用一次 `onLand`。
 *
 * @remarks 找不到起点、终点，或系统要求减少动效时直接落地。
 */
export function flyPin(
	pin: HTMLElement | null,
	from: DOMRect | undefined,
	to: DOMRect | undefined,
	onLand: () => void,
) {
	if (!pin || !from || !to || prefersReducedMotion()) return onLand();
	const host = pin.offsetParent?.getBoundingClientRect() ?? new DOMRect();
	const start = { x: from.left + 30 - host.left, y: from.top + from.height / 2 - host.top };
	const end = {
		x: to.left + Math.min(24, to.width / 2) - host.left,
		y: to.top + to.height / 2 - host.top,
	};
	let landed = false;
	const flight = {
		t: 0,
		paint() {
			const t = Math.min(1, Math.max(0, flight.t));
			const x = start.x + (end.x - start.x) * t;
			const y = start.y + (end.y - start.y) * t - Math.sin(t * Math.PI) * ARC;
			pin.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${(1.3 - 0.3 * t).toFixed(3)})`;
			pin.style.opacity = String(Math.min(1, Math.max(0, (1.02 - flight.t) * 8)));
			if (flight.t > 0.94 && !landed) {
				landed = true;
				onLand();
			}
		},
	};
	pin.hidden = false;
	flight.paint();
	springTo(flight, "t", 1, {
		stiffness: 120,
		damping: 20,
		onDone: () => {
			pin.hidden = true;
		},
	});
}

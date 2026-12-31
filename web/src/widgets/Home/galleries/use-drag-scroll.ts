import { type RefObject, useEffect } from "react";

/** 移动超过这么多像素才算拖，不到就还是点击。 */
const THRESHOLD = 5;
/** 松手后滑行的阻力和停下的速度。 */
const FRICTION = 3.4;
const STOP_SPEED = 12;

/** 用鼠标左右拖一条横向滚动的内容，松手后按速度滑一段。触屏用系统自己的滚动。 */
export function useDragScroll(ref: RefObject<HTMLElement | null>) {
	useEffect(() => {
		const host = ref.current;
		if (!host) return;
		let drag: { x: number; scroll: number; at: number; time: number; speed: number } | null =
			null;
		let moved = false;
		let frame = 0;

		const stop = () => {
			cancelAnimationFrame(frame);
			frame = 0;
		};
		const glide = (from: number) => {
			let speed = from;
			let position = host.scrollLeft;
			let last = performance.now();
			const step = (now: number) => {
				const elapsed = Math.min(0.05, (now - last) / 1000);
				last = now;
				speed *= Math.exp(-elapsed * FRICTION);
				position += speed * elapsed;
				host.scrollLeft = position;
				frame = Math.abs(speed) > STOP_SPEED ? requestAnimationFrame(step) : 0;
			};
			frame = requestAnimationFrame(step);
		};
		const onDown = (event: PointerEvent) => {
			if (event.pointerType !== "mouse" || event.button !== 0) return;
			stop();
			moved = false;
			drag = {
				x: event.clientX,
				scroll: host.scrollLeft,
				at: event.clientX,
				time: event.timeStamp,
				speed: 0,
			};
		};
		const onMove = (event: PointerEvent) => {
			if (!drag) return;
			const distance = event.clientX - drag.x;
			if (!moved && Math.abs(distance) <= THRESHOLD) return;
			moved = true;
			host.toggleAttribute("data-dragging", true);
			host.scrollLeft = drag.scroll - distance;
			const elapsed = Math.max(1, event.timeStamp - drag.time);
			drag.speed = drag.speed * 0.6 + ((event.clientX - drag.at) / elapsed) * 0.4;
			drag.time = event.timeStamp;
			drag.at = event.clientX;
		};
		const onUp = (event: PointerEvent) => {
			if (!drag) return;
			// 停住再松手就不滑
			const held = event.timeStamp - drag.time > 80;
			if (moved && !held) glide(-drag.speed * 1000);
			drag = null;
			host.toggleAttribute("data-dragging", false);
		};
		// 拖完松手时浏览器仍会补一次点击
		const onClick = (event: MouseEvent) => {
			if (!moved) return;
			moved = false;
			event.preventDefault();
			event.stopPropagation();
		};
		const onDragStart = (event: DragEvent) => event.preventDefault();

		host.addEventListener("pointerdown", onDown);
		host.addEventListener("click", onClick, true);
		host.addEventListener("dragstart", onDragStart);
		host.addEventListener("wheel", stop, { passive: true });
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
		return () => {
			stop();
			host.removeEventListener("pointerdown", onDown);
			host.removeEventListener("click", onClick, true);
			host.removeEventListener("dragstart", onDragStart);
			host.removeEventListener("wheel", stop);
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
		};
	}, [ref]);
}

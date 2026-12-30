/** 弹簧的刚度、阻尼与起步方式。 */
export interface SpringOptions {
	stiffness: number;
	damping: number;
	/** 起始速度，省略时接着当前速度走。 */
	velocity?: number;
	/** 等这么久再动，毫秒。 */
	delay?: number;
	onDone?: () => void;
}

/** 被弹簧带着走的一组数值，每帧算完后调用一次 `paint`。 */
export interface SpringTarget {
	paint: () => void;
}

interface Motion extends SpringOptions {
	to: number;
	speed: number;
	wait: number;
}

/** 一帧拆成这么长的小步来算，掉帧时也不会发散，秒。 */
const STEP = 0.006;
const MAX_FRAME = 0.05;

const running = new Map<SpringTarget, Map<string, Motion>>();
let frame = 0;
let last = 0;

/** 系统要求减少动态效果。 */
export const prefersReducedMotion = () =>
	window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

function tick(now: number) {
	const elapsed = Math.min(MAX_FRAME, Math.max(0.001, (now - last) / 1000));
	last = now;
	frame = 0;
	const finished: (() => void)[] = [];
	for (const [target, motions] of running) {
		const values = target as unknown as Record<string, number>;
		for (const [key, motion] of motions) {
			if (motion.wait > 0) {
				motion.wait -= elapsed * 1000;
				continue;
			}
			const steps = Math.max(1, Math.ceil(elapsed / STEP));
			const step = elapsed / steps;
			let value = values[key];
			let { speed } = motion;
			for (let index = 0; index < steps; index++) {
				speed += (-motion.stiffness * (value - motion.to) - motion.damping * speed) * step;
				value += speed * step;
			}
			const near = Math.max(0.004, Math.min(0.25, Math.abs(motion.to) * 0.001 + 0.004));
			if (Math.abs(speed) < near * 12 && Math.abs(value - motion.to) < near) {
				value = motion.to;
				motions.delete(key);
				if (motion.onDone) finished.push(motion.onDone);
			}
			motion.speed = speed;
			values[key] = value;
		}
		if (motions.size === 0) running.delete(target);
		target.paint();
	}
	for (const done of finished) done();
	if (running.size > 0) frame ||= requestAnimationFrame(tick);
}

/**
 * 让 `target[key]` 弹向 `to`。中途再次调用会接着当前的位置和速度改去新的目标；
 * 系统要求减少动态效果时直接到位。
 */
export function springTo<Target extends SpringTarget>(
	target: Target,
	key: Extract<keyof Target, string>,
	to: number,
	options: SpringOptions,
) {
	if (prefersReducedMotion()) {
		springSet(target, key, to);
		target.paint();
		options.onDone?.();
		return;
	}
	let motions = running.get(target);
	if (!motions) {
		motions = new Map();
		running.set(target, motions);
	}
	motions.set(key, {
		...options,
		to,
		speed: options.velocity ?? motions.get(key)?.speed ?? 0,
		wait: options.delay ?? 0,
	});
	if (!frame) {
		last = performance.now();
		frame = requestAnimationFrame(tick);
	}
}

/** 停下 `target[key]` 上的弹簧并直接取这个值，不触发绘制。 */
export function springSet<Target extends SpringTarget>(
	target: Target,
	key: Extract<keyof Target, string>,
	value: number,
) {
	running.get(target)?.delete(key);
	(target as unknown as Record<string, number>)[key] = value;
}

/** 停下 `target` 上的全部弹簧，移除元素时调用。 */
export function springStop(target: SpringTarget) {
	running.delete(target);
}

/** 一粒尘埃，坐标是画布内的 CSS 像素，速度的单位是每秒像素。 */
export interface Particle {
	x: number;
	y: number;
	vx: number;
	vy: number;
	/** 加速度，每秒每秒像素。 */
	ax?: number;
	ay?: number;
	size: number;
	/** 飘多久，秒。 */
	life: number;
	color: string;
	/** 先停在原处多久再飘，秒。 */
	delay?: number;
	/** 开始飘之前不画，用于原来的内容还在的时候。 */
	hiddenUntilMoving?: boolean;
}

/** 画布上的一群尘埃：有粒子时逐帧绘制，散完就停。 */
export interface ParticleField {
	emit: (particle: Particle) => void;
	stop: () => void;
}

/**
 * 在画布上绘制尘埃，边飘边淡出。
 *
 * @param onIdle - 全部散完时调用一次
 */
export function createParticleField(canvas: HTMLCanvasElement, onIdle?: () => void): ParticleField {
	const context = canvas.getContext("2d");
	let alive: (Particle & { age: number })[] = [];
	let frame = 0;
	let last = 0;
	const draw = (now: number) => {
		if (!context) return;
		// 切回标签页时间隔很长，不让粒子一步飞走
		const step = Math.min(0.05, (now - last) / 1000);
		last = now;
		const ratio = window.devicePixelRatio || 1;
		const width = Math.round(canvas.clientWidth * ratio);
		const height = Math.round(canvas.clientHeight * ratio);
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
		}
		context.setTransform(ratio, 0, 0, ratio, 0, 0);
		context.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
		alive = alive.filter((particle) => {
			particle.age += step;
			return particle.age < particle.life;
		});
		for (const particle of alive) {
			if (particle.hiddenUntilMoving && particle.age < 0) continue;
			const age = Math.max(0, particle.age);
			const left = 1 - age / particle.life;
			context.globalAlpha = left;
			context.fillStyle = particle.color;
			context.beginPath();
			context.arc(
				particle.x + particle.vx * age + ((particle.ax ?? 0) * age * age) / 2,
				particle.y + particle.vy * age + ((particle.ay ?? 0) * age * age) / 2,
				(particle.size / 2) * (0.5 + left / 2),
				0,
				Math.PI * 2,
			);
			context.fill();
		}
		if (alive.length > 0) {
			frame = requestAnimationFrame(draw);
		} else {
			frame = 0;
			onIdle?.();
		}
	};
	return {
		emit(particle) {
			if (!context) return;
			alive.push({ ...particle, age: -(particle.delay ?? 0) });
			if (!frame) {
				last = performance.now();
				frame = requestAnimationFrame(draw);
			}
		},
		stop() {
			cancelAnimationFrame(frame);
			frame = 0;
			alive = [];
			context?.clearRect(0, 0, canvas.width, canvas.height);
		},
	};
}

/** 粒子飘出元素之外的余量。 */
const SCATTER_MARGIN = 64;

/**
 * 在页面最上层铺一块比 `box` 大一圈的画布，散完自己移除。
 *
 * @returns 粒子场，以及画布左上角的屏幕坐标
 */
export function createParticleLayer(box: DOMRect, margin = SCATTER_MARGIN) {
	const canvas = document.createElement("canvas");
	canvas.setAttribute("aria-hidden", "true");
	canvas.dataset.chatParticles = "";
	const left = box.left - margin;
	const top = box.top - margin;
	Object.assign(canvas.style, {
		position: "fixed",
		left: `${left}px`,
		top: `${top}px`,
		width: `${box.width + margin * 2}px`,
		height: `${box.height + margin * 2}px`,
		pointerEvents: "none",
		zIndex: "var(--layer-float)",
	});
	document.body.append(canvas);
	return { canvas, field: createParticleField(canvas, () => canvas.remove()), left, top };
}

/**
 * 让元素里标了 `data-dust` 的部分碎成尘埃散开，自左向右依次飘走。
 *
 * @remarks 只画动画，元素由调用方移除。系统要求减少动态效果时什么也不做。
 */
export function scatter(element: HTMLElement) {
	if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
	const box = element.getBoundingClientRect();
	if (!box.width || !box.height) return;
	const { canvas, field, left, top } = createParticleLayer(box);
	let count = 0;
	for (const part of element.querySelectorAll<HTMLElement>("[data-dust]")) {
		const area = part.getBoundingClientRect();
		const { color } = getComputedStyle(part);
		const amount = Math.min(180, Math.round((area.width * area.height) / 14));
		for (let i = 0; i < amount; i++) {
			const x = area.left + Math.random() * area.width;
			field.emit({
				x: x - left,
				y: area.top + Math.random() * area.height - top,
				vx: 12 + Math.random() * 46,
				vy: -8 - Math.random() * 44,
				size: 1.5 + Math.random() * 1.5,
				life: 0.45 + Math.random() * 0.45,
				delay: ((x - box.left) / box.width) * 0.25,
				color,
			});
			count++;
		}
	}
	if (count === 0) canvas.remove();
}

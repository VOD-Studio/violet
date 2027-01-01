import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useWaterside, type WatersideCover } from "./use-waterside";
import styles from "./Waterside.module.css";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
/** 封面露出小半截就该升起来，不让人对着空位滚半天。 */
const REACH = "0px 0px 160px 0px";

const NARROW_DEPTH = 0.57;

/** 底边站在同一条水线上的几张。 */
interface Rack {
	/** 水线离容器上沿多远。 */
	waterline: number;
	keys: string[];
	narrow: boolean;
}

function offsetBottom(element: HTMLElement, host: HTMLElement) {
	let y = element.offsetHeight;
	for (
		let node: Element | null = element;
		node instanceof HTMLElement && node !== host;
		node = node.offsetParent
	) {
		y += node.offsetTop;
	}
	return y;
}

function measureRacks(host: HTMLElement): Rack[] {
	const racks: Rack[] = [];
	const narrow = window.matchMedia("(max-width: 899px)").matches;
	for (const element of host.querySelectorAll<HTMLElement>("[data-cover]")) {
		const key = element.dataset.cover ?? "";
		const bottom = offsetBottom(element, host);
		const rack = racks.find(({ waterline }) => Math.abs(waterline - bottom) < 3);
		if (rack) rack.keys.push(key);
		else racks.push({ waterline: bottom, keys: [key], narrow });
	}
	return racks;
}

export interface RackMirrorsProps {
	/** 定位容器，里面按样式排成几排封面，每张带 `data-cover`。 */
	hostRef: RefObject<HTMLElement | null>;
	covers: readonly WatersideCover[];
	/** 倒影最深多少像素，不能超过两排之间的水面；手机上两排挨得近，减到六成。 */
	depth: number;
}

/**
 * 给排成好几排的封面配上倒影，滚到哪排哪排升起来。每排几张由样式决定，这里量出来再分。
 * 放在容器的最后，要在 `WaterStageProvider` 里。
 */
export function RackMirrors({ hostRef, covers, depth }: RackMirrorsProps) {
	const [racks, setRacks] = useState<Rack[]>([]);
	// 第一次提交时外层容器的 ref 还没挂上，同步再来一轮才量得到，仍然赶在绘制之前
	const [attached, setAttached] = useState(false);
	const order = covers.map(({ key }) => key).join();

	useIsomorphicLayoutEffect(() => setAttached(true), []);
	useIsomorphicLayoutEffect(() => {
		const host = hostRef.current;
		if (!attached || !host) return;
		const measure = () => {
			const next = measureRacks(host);
			setRacks((racks) => (JSON.stringify(racks) === JSON.stringify(next) ? racks : next));
		};
		measure();
		const resized = new ResizeObserver(measure);
		resized.observe(host);
		return () => resized.disconnect();
	}, [hostRef, order, attached]);

	return racks.map(({ waterline, keys, narrow }) => (
		<RackMirror
			key={keys.join()}
			hostRef={hostRef}
			waterline={waterline}
			covers={covers.filter(({ key }) => keys.includes(key))}
			depth={narrow ? Math.round(depth * NARROW_DEPTH) : depth}
		/>
	));
}

interface RackMirrorProps extends RackMirrorsProps {
	waterline: number;
}

function RackMirror({ hostRef, waterline, covers, depth }: RackMirrorProps) {
	const mirrorRef = useRef<HTMLDivElement>(null);
	useWaterside({
		rowRef: hostRef,
		mirrorRef,
		covers,
		arrangement: covers.map(({ key }) => key).join(),
		depth,
		riseOnReach: REACH,
	});
	return (
		<div
			ref={mirrorRef}
			aria-hidden="true"
			className={styles.mirror}
			style={{ top: waterline - 6, height: depth + 20, pointerEvents: "none" }}
		/>
	);
}

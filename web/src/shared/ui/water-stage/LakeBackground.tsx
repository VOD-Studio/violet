import { createLakePainter } from "@shared/lib/water/lake-painter";
import { type RefObject, useEffect, useRef } from "react";
import styles from "./LakeBackground.module.css";
import { useWaterScene, useWaterStage } from "./WaterStage";

export interface LakeBackgroundProps {
	/** 从它的上沿起，下面的内容把湖整个盖住；滚到那里时停下不画。 */
	coverRef?: RefObject<HTMLElement | null>;
}

/** 垫在整页后面、固定在视口里的湖。 */
export function LakeBackground({ coverRef }: LakeBackgroundProps) {
	const hostRef = useRef<HTMLDivElement>(null);
	const glowRef = useRef<HTMLDivElement>(null);
	const stage = useWaterStage();
	const sceneRef = useWaterScene(hostRef, { open: createLakePainter, maxRatio: 1.5 });

	// 白天和夜里之间，水上有一会儿晚霞
	useEffect(
		() =>
			stage?.onDusk((dusk) => {
				if (glowRef.current) {
					glowRef.current.style.opacity = Math.sin(Math.PI * dusk).toFixed(3);
				}
			}),
		[stage],
	);

	useEffect(() => {
		const cover = coverRef?.current;
		if (!stage || !cover || typeof IntersectionObserver === "undefined") return;
		const observer = new IntersectionObserver(
			([entry]) => sceneRef.current?.setVisible(!entry?.isIntersecting),
			// 只看视口最上面的一条线
			{ rootMargin: "0px 0px -100% 0px" },
		);
		observer.observe(cover);
		return () => observer.disconnect();
	}, [stage, coverRef, sceneRef]);

	return (
		<div ref={hostRef} aria-hidden="true" className={styles.lake}>
			<div ref={glowRef} className={styles.glow} />
		</div>
	);
}

import {
	createWaterStage,
	type WaterScene,
	type WaterSceneOptions,
	type WaterStage,
} from "@shared/lib/water/water-stage";
import {
	createContext,
	type ReactNode,
	type RefObject,
	useContext,
	useEffect,
	useEffectEvent,
	useRef,
	useState,
} from "react";

const StageContext = createContext<WaterStage | null>(null);

/** 里面的几层水面共用一个时钟、天色和水波。 */
export function WaterStageProvider({ children }: { children: ReactNode }) {
	const [stage, setStage] = useState<WaterStage | null>(null);
	useEffect(() => {
		const created = createWaterStage();
		setStage(created);
		return () => {
			setStage(null);
			created.dispose();
		};
	}, []);
	return <StageContext value={stage}>{children}</StageContext>;
}

/** 当前页面的水面；服务端渲染和首帧还没有。 */
export const useWaterStage = () => useContext(StageContext);

/**
 * 在宿主元素里铺一层水面画布。
 *
 * @param enabled - 为 false 时先不建画布，用于等贴图该下载了再开始
 * @returns 画好以后可用的操作，画布还没建时 `current` 为空
 */
export function useWaterScene(
	hostRef: RefObject<HTMLElement | null>,
	{ open, maxRatio, lively = false }: Omit<WaterSceneOptions, "host">,
	enabled = true,
): RefObject<WaterScene | null> {
	const stage = useWaterStage();
	const sceneRef = useRef<WaterScene | null>(null);
	const openLatest = useEffectEvent(open);
	useEffect(() => {
		const host = hostRef.current;
		if (!stage || !host || !enabled) return;
		const scene = stage.addScene({
			host,
			open: (gl, redraw) => openLatest(gl, redraw),
			maxRatio,
			lively,
		});
		sceneRef.current = scene;
		return () => {
			sceneRef.current = null;
			scene.dispose();
		};
	}, [stage, hostRef, enabled, maxRatio, lively]);
	return sceneRef;
}

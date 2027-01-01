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
	useCallback,
	useContext,
	useEffect,
	useEffectEvent,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";

/** 放着舞台的格子。挂载后舞台才建好，格子本身一直是同一个。 */
interface StageSlot {
	stage: WaterStage | null;
	listeners: Set<() => void>;
}

const StageContext = createContext<StageSlot | null>(null);

/**
 * 里面的几层水面共用一个时钟、天色和水波。
 *
 * @remarks context 的值不能在挂载后再换：值一变，React 会把下面还没水合完的 Suspense 块都重画一遍，
 * 服务端排好的公式就退回原文了。所以只通知用到舞台的组件。
 */
export function WaterStageProvider({ children }: { children: ReactNode }) {
	const [slot] = useState<StageSlot>(() => ({ stage: null, listeners: new Set() }));
	useEffect(() => {
		const put = (stage: WaterStage | null) => {
			slot.stage = stage;
			for (const listener of slot.listeners) listener();
		};
		const created = createWaterStage();
		put(created);
		return () => {
			put(null);
			created.dispose();
		};
	}, [slot]);
	return <StageContext value={slot}>{children}</StageContext>;
}

/** 当前页面的水面；服务端渲染和首帧还没有。 */
export function useWaterStage(): WaterStage | null {
	const slot = useContext(StageContext);
	const subscribe = useCallback(
		(listener: () => void) => {
			slot?.listeners.add(listener);
			return () => slot?.listeners.delete(listener);
		},
		[slot],
	);
	return useSyncExternalStore(
		subscribe,
		() => slot?.stage ?? null,
		() => null,
	);
}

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

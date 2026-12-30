import { type RefObject, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createSideRoom, SIDE_WIDTH, type SideRoom } from "../lib/side-room";

/** 比这窄时侧栏直接盖在对话上，不让位。 */
const QUERY = "(min-width: 1081px)";
const subscribe = (callback: () => void) => {
	const query = window.matchMedia(QUERY);
	query.addEventListener("change", callback);
	return () => query.removeEventListener("change", callback);
};

/** 右边开着侧栏时，对话让出它的宽度。 */
export function useSideRoom(host: RefObject<HTMLElement | null>, open: boolean) {
	const wide = useSyncExternalStore(
		subscribe,
		() => window.matchMedia(QUERY).matches,
		() => false,
	);
	const room = useRef<{ host: HTMLElement; side: SideRoom } | null>(null);
	useLayoutEffect(() => {
		const element = host.current;
		if (!element) return;
		if (room.current?.host !== element) {
			room.current?.side.dispose();
			room.current = { host: element, side: createSideRoom(element) };
		}
		room.current.side.give(open && wide ? SIDE_WIDTH : 0);
	});
	useLayoutEffect(
		() => () => {
			room.current?.side.dispose();
			room.current = null;
		},
		[],
	);
}

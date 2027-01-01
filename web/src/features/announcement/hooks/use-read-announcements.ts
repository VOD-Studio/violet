import { useEffect } from "react";
import { create } from "zustand";
import { readAnnouncementIds, writeAnnouncementIds } from "../lib/read-ids";

/** 整页和顶上的浮条可能同时在，看过的编号放在一处，一边标了另一边马上跟着变。 */
const useReadStore = create<{ ids: Set<number> | null }>(() => ({ ids: null }));

/** 看过的公告编号；只有浏览器知道，服务端和水合首帧是 null。 */
export function useReadAnnouncements(): Set<number> | null {
	useEffect(() => useReadStore.setState({ ids: readAnnouncementIds() }), []);
	return useReadStore((state) => state.ids);
}

/** 把这些公告记成看过。 */
export function markAnnouncementsRead(ids: Iterable<number>): void {
	const next = new Set([...(useReadStore.getState().ids ?? readAnnouncementIds()), ...ids]);
	writeAnnouncementIds(next);
	useReadStore.setState({ ids: next });
}

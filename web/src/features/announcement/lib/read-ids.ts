const KEY = "announcement:read-ids";

/** 这个浏览器看过的公告编号；存储读不了或内容坏了时当作都没看过。 */
export function readAnnouncementIds(): Set<number> {
	try {
		return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]").map(Number));
	} catch {
		return new Set();
	}
}

/** 记下看过的公告；隐私模式等写不进去时只是这次不记，下次还会出现。 */
export function writeAnnouncementIds(ids: Iterable<number>): void {
	try {
		localStorage.setItem(KEY, JSON.stringify([...ids]));
	} catch {
		// 同上
	}
}

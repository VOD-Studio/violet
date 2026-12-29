import { useQueries } from "@tanstack/react-query";
import { type ReactNode, useContext, useMemo, useRef } from "react";
import { fetchAppearances } from "../../api/appearance";
import { appearanceKeys, useOwnChatAppearance } from "../../api/appearance-queries";
import { appearanceBatches, normalizeAppearanceUserIDs } from "../../lib/appearance";
import type { ChatAppearance } from "../../model/appearance";
import { ChatAppearanceContext, type ChatAppearanceScope } from "../../model/appearance-context";

export interface ChatAppearanceProviderProps {
	/** 登录用户,用于按账号隔离的查询。 */
	currentUserID: string;
	/** 可见会话用户或已加载的发送者;自动去重。 */
	userIDs: readonly string[];
	/** 原聊天子树,不加布局包装直接渲染。 */
	children: ReactNode;
}

function sameStringSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
	if (a.size !== b.size) return false;
	for (const item of a) {
		if (!b.has(item)) return false;
	}
	return true;
}

function sameAppearanceMap(
	a: Readonly<Record<string, ChatAppearance>>,
	b: Readonly<Record<string, ChatAppearance>>,
): boolean {
	const aKeys = Object.keys(a);
	const bKeys = Object.keys(b);
	if (aKeys.length !== bKeys.length) return false;
	for (const key of aKeys) {
		if (a[key] !== b[key]) return false;
	}
	return true;
}

/** 挂在消息面板内时批量聚合可见用户并继承侧栏数据。 */
export function ChatAppearanceProvider({
	currentUserID,
	userIDs,
	children,
}: ChatAppearanceProviderProps) {
	const parentScope = useContext(ChatAppearanceContext);
	const parent = parentScope?.currentUserID === currentUserID ? parentScope : null;
	const ids = useMemo(
		() => normalizeAppearanceUserIDs([...userIDs, currentUserID]),
		[userIDs, currentUserID],
	);
	const batches = useMemo(() => {
		const missing = ids.filter((id) => id !== currentUserID && !parent?.coveredIDs.has(id));
		return appearanceBatches(missing);
	}, [ids, currentUserID, parent?.coveredIDs]);
	const self = useOwnChatAppearance(currentUserID);
	const batchValues = useQueries({
		queries: batches.map((batch) => ({
			queryKey: appearanceKeys.batch(currentUserID, batch),
			queryFn: ({ signal }: { signal: AbortSignal }) => fetchAppearances(batch, signal),
			enabled: Boolean(currentUserID),
			staleTime: 2 * 60_000,
			refetchInterval: 5 * 60_000,
			refetchIntervalInBackground: false,
			refetchOnWindowFocus: false,
			retry: false,
		})),
		combine: (results) =>
			Object.assign(
				{} as Record<string, ChatAppearance>,
				...results.map((result) => result.data ?? {}),
			),
	});
	// 仅在覆盖集合或外观条目实际变化时更换 Context 引用，避免无关重渲染击穿子组件 React.memo。
	const prevScopeRef = useRef<ChatAppearanceScope | null>(null);
	const value = useMemo<ChatAppearanceScope>(() => {
		const nextCovered = new Set([...(parent?.coveredIDs ?? []), ...ids]);
		const nextValues: Record<string, ChatAppearance> = Object.assign(
			{},
			parent?.values,
			batchValues,
			self.data && currentUserID ? { [currentUserID]: self.data } : {},
		);
		const prev = prevScopeRef.current;
		if (
			prev &&
			prev.currentUserID === currentUserID &&
			sameStringSet(prev.coveredIDs, nextCovered) &&
			sameAppearanceMap(prev.values, nextValues)
		) {
			return prev;
		}
		const next: ChatAppearanceScope = {
			currentUserID,
			coveredIDs: nextCovered,
			values: nextValues,
		};
		prevScopeRef.current = next;
		return next;
	}, [currentUserID, parent, ids, batchValues, self.data]);
	return (
		<ChatAppearanceContext.Provider value={value}>{children}</ChatAppearanceContext.Provider>
	);
}

import { useCallback, useEffect, useState } from "react";

/** 每次重试前的等待，逐次拉长，给暂时连不上的来源留出恢复时间。 */
const RETRY_DELAYS = [1500, 5000, 15000];

/**
 * 图片加载失败后自动重试。浏览器自己不会再请求失败的图片，要换掉节点才会重新加载。
 *
 * @returns `attempt` 用作 `<img>` 的 key，`onError` 交给 `<img>`；`waiting` 表示正在等待下一次重试，
 * `failed` 表示已经放弃，此时可以用 `retry` 立即再试
 */
export function useImageRetry() {
	const [attempt, setAttempt] = useState(0);
	const [failures, setFailures] = useState(0);
	const failed = failures > RETRY_DELAYS.length;
	const waiting = !failed && failures > 0 && attempt < failures;

	useEffect(() => {
		if (!waiting) return;
		const timer = window.setTimeout(() => setAttempt(failures), RETRY_DELAYS[failures - 1]);
		return () => window.clearTimeout(timer);
	}, [waiting, failures]);

	const onError = useCallback(() => setFailures(attempt + 1), [attempt]);
	const retry = useCallback(() => {
		setFailures(0);
		setAttempt(0);
	}, []);
	return { attempt, waiting, failed, onError, retry };
}
